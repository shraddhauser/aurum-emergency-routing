import pandas as pd
import numpy as np
import pickle
import os
import logging
import requests
from fastapi import FastAPI, HTTPException, UploadFile, File
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from typing import List, Optional

from dotenv import load_dotenv

from nexus import ApexOutput, RouteRequest, BatchRouteRequest, Hospital, route_single_patient, route_mce_batch, add_roadblock, clear_roadblocks

# Local runs read the repo-root .env; variables already set (e.g. by Docker) win
load_dotenv(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", ".env"))

logging.basicConfig(
    level=os.getenv("LOG_LEVEL", "INFO").upper(),
    format="%(asctime)s %(levelname)s %(name)s: %(message)s",
)
log = logging.getLogger("aurum.ml")

NODE_SERVER_URL = os.getenv("NODE_SERVER_URL", "http://localhost:3001")
BROADCAST_URL = f"{NODE_SERVER_URL}/api/internal/broadcast"


def hub_headers() -> dict:
    """Shared secret the Node hub requires on /api/internal/broadcast."""
    return {"X-Internal-Token": os.getenv("INTERNAL_API_TOKEN", "")}

app = FastAPI(title="AURUM ML Engine — APEX & NEXUS")

# Comma-separated list of browser origins allowed to call the ML engine
CORS_ORIGINS = [o.strip() for o in os.getenv(
    "CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173").split(",") if o.strip()]

app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

DIR_PATH = os.path.dirname(__file__)
# Override with APEX_MODELS_DIR (the tests point it at a temp folder)
MODELS_DIR = os.getenv('APEX_MODELS_DIR', os.path.join(DIR_PATH, 'models'))

# Load APEX models and Encoders on startup
try:
    with open(os.path.join(MODELS_DIR, 'apex_icu.pkl'), 'rb') as f:
        apex_icu = pickle.load(f)
    with open(os.path.join(MODELS_DIR, 'apex_ventilator.pkl'), 'rb') as f:
        apex_ventilator = pickle.load(f)
    with open(os.path.join(MODELS_DIR, 'apex_specialist.pkl'), 'rb') as f:
        apex_specialist = pickle.load(f)
    with open(os.path.join(MODELS_DIR, 'shap_explainer.pkl'), 'rb') as f:
        shap_explainer = pickle.load(f)
    with open(os.path.join(MODELS_DIR, 'label_encoders.pkl'), 'rb') as f:
        encoders = pickle.load(f)
        le_spec = encoders['specialist']
        le_cc = encoders.get('chief_complaint')
        le_moi = encoders.get('mechanism_of_injury')
except FileNotFoundError:
    log.warning("APEX models not found in %s; run generate_training_data.py and train_apex.py", MODELS_DIR)
    apex_icu, apex_ventilator, apex_specialist, shap_explainer, le_spec = None, None, None, None, None
    le_cc, le_moi = None, None

# Models trained before the feature encoders were saved: rebuild them from the
# generator's category lists. LabelEncoder sorts its classes, so this gives the
# same codes training used.
if le_cc is None or le_moi is None:
    from sklearn.preprocessing import LabelEncoder
    from generate_training_data import CHIEF_COMPLAINTS, MECHANISMS
    le_cc = LabelEncoder().fit(CHIEF_COMPLAINTS)
    le_moi = LabelEncoder().fit(MECHANISMS)

UNKNOWN_CATEGORY = -1


def encode_category(encoder, value: str) -> int:
    """Encode text exactly as training did; UNKNOWN_CATEGORY for unseen values."""
    key = value.strip().lower()
    classes = list(encoder.classes_)
    return classes.index(key) if key in classes else UNKNOWN_CATEGORY


class PatientVitals(BaseModel):
    patient_id: str
    heart_rate: int
    systolic_bp: int
    diastolic_bp: int
    spo2: float
    respiratory_rate: int
    temperature: float
    gcs_score: int
    age: int
    sex: str
    chief_complaint: str
    mechanism_of_injury: str

def preprocess_input(data: PatientVitals) -> pd.DataFrame:
    # Feature engineering to match training
    pulse_pressure = data.systolic_bp - data.diastolic_bp
    shock_index = data.heart_rate / (data.systolic_bp + 1e-5)
    
    # Safe encoding maps
    sex_encoded = 1 if data.sex.lower() == 'male' else 0
    # Same LabelEncoder codes as training (previously abs(hash(text)) % 5, which
    # changed on every process start and never matched the training codes)
    cc_encoded = encode_category(le_cc, data.chief_complaint)
    moi_encoded = encode_category(le_moi, data.mechanism_of_injury)

    df = pd.DataFrame([{
        'age': data.age,
        'sex_encoded': sex_encoded,
        'cc_encoded': cc_encoded,
        'moi_encoded': moi_encoded,
        'heart_rate': data.heart_rate,
        'systolic_bp': data.systolic_bp,
        'diastolic_bp': data.diastolic_bp,
        'spo2': data.spo2,
        'respiratory_rate': data.respiratory_rate,
        'temperature': data.temperature,
        'gcs_score': data.gcs_score,
        'pulse_pressure': pulse_pressure,
        'shock_index': shock_index
    }])
    return df

def models_loaded() -> bool:
    return None not in (apex_icu, apex_ventilator, apex_specialist, shap_explainer, le_spec)


@app.get("/health")
def health():
    """200 when the APEX models are loaded and predictions can be served; 503 otherwise."""
    loaded = models_loaded()
    body = {"status": "ok" if loaded else "degraded", "models_loaded": loaded}
    return JSONResponse(body, status_code=200 if loaded else 503)


@app.post("/ml/predict")
async def apex_predict(vitals: PatientVitals):
    if (apex_icu is None or apex_ventilator is None or 
        apex_specialist is None or le_spec is None or 
        shap_explainer is None):
        raise HTTPException(status_code=503, detail="Models not loaded")

    df = preprocess_input(vitals)
    
    # 1. Predictions
    needs_icu = int(apex_icu.predict(df)[0])
    needs_ventilator = int(apex_ventilator.predict(df)[0])
    
    spec_pred_idx = int(apex_specialist.predict(df)[0])
    specialist_required = str(le_spec.inverse_transform([spec_pred_idx])[0])
    
    # 2. SHAP Values 
    shap_vals = shap_explainer.shap_values(df)
    feature_names = df.columns.tolist()
    
    if isinstance(shap_vals, list):
        base_shap = shap_vals[1][0] if len(shap_vals) > 1 else shap_vals[0][0]
    else:
        base_shap = shap_vals[0]
        
    shap_dict = {str(feat): round(float(val), 4) for feat, val in zip(feature_names, base_shap, strict=True)}
    
    # 3. Algorithm scoring composites
    severity_normalised = ((vitals.gcs_score / 15) * 0.4) + ((vitals.spo2 / 100) * 0.6)
    gcs_normalised = vitals.gcs_score / 15
    spo2_normalised = vitals.spo2 / 100
    
    survivability_score = (0.4 * (1 - severity_normalised)) + (0.3 * gcs_normalised) + (0.3 * spo2_normalised)
    
    # Simple rule for 1-5 scalar severity
    predicted_severity = 5 if needs_icu or needs_ventilator else 3
    if vitals.gcs_score == 15 and vitals.systolic_bp > 100:
        predicted_severity = 1
    elif vitals.gcs_score < 9:
        predicted_severity = 4
    
    return {
        "needs_icu": bool(needs_icu),
        "needs_ventilator": bool(needs_ventilator),
        "specialist_required": specialist_required,
        "predicted_severity": predicted_severity,
        "survivability_score": round(survivability_score, 2),
        "shap_values": shap_dict
    }

class DispatchVitals(BaseModel):
    """Vitals for /api/dispatch; anything omitted falls back to a default below."""
    heart_rate: Optional[int] = Field(None, ge=0, le=300)
    systolic_bp: Optional[int] = Field(None, ge=0, le=300)
    spo2: Optional[float] = Field(None, ge=0, le=100)
    respiratory_rate: Optional[int] = Field(None, ge=0, le=100)
    gcs: Optional[int] = Field(None, ge=3, le=15)

class DispatchRequest(BaseModel):
    vitals: DispatchVitals
    lat: float = Field(ge=-90, le=90)
    lng: float = Field(ge=-180, le=180)
    scene_severity: Optional[str] = None

@app.post("/api/dispatch")
async def handle_dispatch(req: DispatchRequest):
    """
    Simulates a full mock dispatch cycle natively inside Python
    combining APEX prediction with NEXUS routing.
    """
    try:
        # Pre-populate vitals struct
        given = req.vitals.model_dump(exclude_none=True)
        vitals_obj = PatientVitals(
            patient_id=f"PAT-{np.random.randint(1000, 9999)}",
            heart_rate=given.get("heart_rate", 90),
            systolic_bp=given.get("systolic_bp", 120),
            diastolic_bp=80,
            spo2=given.get("spo2", 98.0),
            respiratory_rate=given.get("respiratory_rate", 16),
            temperature=37.0,
            gcs_score=given.get("gcs", 15),
            age=45, sex="Male", chief_complaint="trauma", mechanism_of_injury="fall"
        )
        
        # 1. Run APEX Model
        apex_res = await apex_predict(vitals_obj)
        apex_output = ApexOutput(**apex_res)
        
        # 2. Get global hospitals from Node.js (mock fallback for demo if Node is down)
        try:
            hospitals_resp = requests.get(f"{NODE_SERVER_URL}/api/hospitals", timeout=2)
            hospitals = hospitals_resp.json()
        except Exception as err:
            raise HTTPException(status_code=500, detail="Backend data service unavailable") from err
            
        h_objs = []
        for x in hospitals:
            # mock mapping missing bools if any
            h_objs.append(Hospital(
                id=x.get("id"), name=x.get("name"), lat=x.get("lat"), lng=x.get("lng"),
                avail_icu_beds=x.get("avail_icu_beds", 10), avail_gen_beds=x.get("avail_gen_beds", 50),
                avail_ventilators=x.get("avail_ventilators", 5), current_load_pct=x.get("current_load_pct", 50),
                has_trauma_centre=x.get("has_trauma_centre", False), has_neurosurgery=x.get("has_neurosurgery", False),
                has_cardiac_surgery=x.get("has_cardiac_surgery", False), has_cath_lab=x.get("has_cath_lab", False),
                has_burn_unit=x.get("has_burn_unit", False), has_paediatrics=x.get("has_paediatrics", False)
            ))
            
        # Twist 1 Override
        if req.scene_severity == "SEVERE":
            # Force filter to level 1 trauma centers
            h_objs = [h for h in h_objs if h.has_trauma_centre]
            if not h_objs: # Fallback if none exist in mock DB
                h_objs = [Hospital(
                    id="H-TRAUMA-1", name="Regional Level 1 Trauma Center", lat=req.lat+0.01, lng=req.lng+0.01,
                    avail_icu_beds=10, avail_gen_beds=50, avail_ventilators=5, current_load_pct=20,
                    has_trauma_centre=True, has_neurosurgery=True, has_cardiac_surgery=True,
                    has_cath_lab=True, has_burn_unit=True, has_paediatrics=True
                )]
            
        route_req = RouteRequest(
            patient_id=vitals_obj.patient_id,
            patient_lat=req.lat, patient_lng=req.lng, age=45,
            apex_output=apex_output, hospitals_list=h_objs
        )
        
        # 3. Route with Nexus
        routing_result = await nexus_route_single(route_req)
        if routing_result["status"] != "success":
            return {"status": "error", "message": "Routing failed: Constraints met none."}
            
        # Broadcast global Dispatch Event
        dist_data = {
            "type": "NEW_DISPATCH",
            "data": {
                "patient_id": vitals_obj.patient_id,
                "lat": req.lat, "lng": req.lng,
                "prediction": apex_res,
                "routed_to": routing_result["recommended_hospital"]["hospital_name"],
                "hospital_id": routing_result["recommended_hospital"]["hospital_id"],
                "transit_time_min": routing_result["recommended_hospital"]["transit_time_min"],
                "severity": req.scene_severity
            }
        }
        requests.post(BROADCAST_URL, headers=hub_headers(), json={
            "event": "message", 
            "payload": dist_data
        }, timeout=2)
            
        return {
            "status": "success",
            "routed_to": routing_result["recommended_hospital"]["hospital_name"],
            "hospital_id": routing_result["recommended_hospital"]["hospital_id"],
            "transit_min": routing_result["recommended_hospital"]["transit_time_min"]
        }
    except Exception as e:
        return {"status": "error", "message": str(e)}

@app.post("/api/analyze-scene")
async def analyze_scene(image: UploadFile = File(...)):
    """
    Twist 1 endpoint: Accepts a scene image and instantly estimates trauma severity.
    For this pilot, we use file size as a proxy for a mock classification to avoid loading a heavy Vision model.
    """
    content = await image.read()
    size_kb = len(content) / 1024
    
    # Mocking logic for demo purposes:
    # E.g. image names or sizes determine classification
    # SEVERE is triggered if filename has 'crash', 'severe', or size > 500KB
    filename = image.filename.lower()
    
    if "crash" in filename or "severe" in filename or size_kb > 500:
        severity = "SEVERE"
        confidence = round(np.random.uniform(0.85, 0.99), 2)
    elif "minor" in filename or size_kb < 100:
        severity = "LOW"
        confidence = round(np.random.uniform(0.70, 0.90), 2)
    else:
        severity = "MODERATE"
        confidence = round(np.random.uniform(0.60, 0.85), 2)
        
    return {
        "scene_severity": severity,
        "confidence": confidence,
        "message": f"Scene assessed as {severity} TRAUMA based on visual indicators."
    }

class Roadblock(BaseModel):
    lat: float = Field(ge=-90, le=90)
    lng: float = Field(ge=-180, le=180)
    radius_km: float = Field(2.0, gt=0, le=50)

@app.post("/api/roadblock")
async def trigger_roadblock(block: Roadblock):
    add_roadblock(block.lat, block.lng, block.radius_km)
    # Broadcast to Node server so all clients know
    try:
        payload = {"lat": block.lat, "lng": block.lng, "radius_km": block.radius_km}
        requests.post(BROADCAST_URL, headers=hub_headers(), json={
            "event": "roadblock:added",
            "payload": payload
        }, timeout=2)
    except Exception as e:
        log.warning("failed to broadcast roadblock:added: %s", e)
        
    return {"status": "success", "message": "Roadblock added and global transit times updated."}

@app.post("/api/clear-roadblocks")
async def clr_roadblocks():
    clear_roadblocks()
    return {"status": "success"}

# --- NEXUS ENDPOINTS ---
@app.post("/ml/route")
async def nexus_route_single(req: RouteRequest):
    """
    Stage 4.2 Endpoint:
    Receives APEX output + Hospital List and computes the optimal single destination.
    """
    try:
        routing_result = route_single_patient(req)
        
        # Bridge to Node.js WebSocket via internal broadcast
        recommended = routing_result.get("recommended_hospital", {})
        payload = {
            "patient_id": req.patient_id,
            "patient_code": getattr(req, "patient_code", req.patient_id),
            "routed_to_hospital_id": recommended.get("hospital_id", "hosp-unknown"),
            "hospital_name": recommended.get("hospital_name", "Unknown"),
            "survivability_score": req.apex_output.survivability_score,
            "all_hospitals_scored": routing_result.get("all_scored", []),
            "shap_explanation": req.apex_output.shap_values
        }
        
        try:
            requests.post(BROADCAST_URL, headers=hub_headers(), json={
                "event": "routing:decision",
                "payload": payload
            }, timeout=2)
            log.info("broadcast routing:decision for patient %s", req.patient_id)
        except Exception as bridge_err:
            log.warning("failed to broadcast routing:decision: %s", bridge_err)

        return routing_result
    except Exception as e:
        # Log the details; do not send internal exception text to the client
        log.exception("routing failed for patient %s", req.patient_id)
        raise HTTPException(status_code=500, detail="Routing failed") from e


@app.post("/ml/mce-route")
async def nexus_route_mce(req: BatchRouteRequest, global_hospitals: List[Hospital]):
    """
    Stage 4.3 Endpoint:
    Mass Casualty Event (MCE) Batch Routing.
    Assigns N patients to M hospitals using advanced Integer Linear Programming.
    """
    try:
        batch_result = route_mce_batch(req, global_hospitals)
        
        # Bridge to Node.js WebSockets
        try:
            payload = {
                "event_id": req.event_id or "MCE-UNKNOWN",
                "patient_ids": [p.patient_id for p in req.patients],
                "assignments": batch_result.get("assignments", [])
            }
            requests.post(BROADCAST_URL, headers=hub_headers(), json={
                "event": "mce:triggered",
                "payload": payload
            }, timeout=2)
            log.info("broadcast mce:triggered for event %s", payload["event_id"])
        except Exception as bridge_err:
            log.warning("failed to broadcast mce:triggered: %s", bridge_err)

        return batch_result
    except Exception as e:
        log.exception("MCE routing failed for event %s", req.event_id)
        raise HTTPException(status_code=500, detail="MCE routing failed") from e

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)
