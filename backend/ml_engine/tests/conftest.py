"""Shared fixtures for the ML engine tests.

No network, no GPU, no real model files: APEX is trained once per test session
on a small slice of the SYNTHETIC generator's output, in a temp folder.
"""
import importlib
import os

import pytest

from generate_training_data import generate_training_data
from nexus import ApexOutput, Hospital, RouteRequest, clear_roadblocks
from train_apex import train_apex


@pytest.fixture(scope="session")
def apex_models_dir(tmp_path_factory):
    work = tmp_path_factory.mktemp("apex")
    csv_path = work / "training_data.csv"
    models_dir = work / "models"
    generate_training_data(num_samples=1500, output_path=str(csv_path))
    train_apex(csv_path=str(csv_path), models_dir=str(models_dir))
    return str(models_dir)


@pytest.fixture(scope="session")
def main_module(apex_models_dir):
    """Import main.py with APEX_MODELS_DIR pointing at the session's temp models."""
    os.environ["APEX_MODELS_DIR"] = apex_models_dir
    import main

    return importlib.reload(main)


class _NoNetwork:
    """Replaces `requests` in main.py: records calls, never touches the network."""

    def __init__(self, hospitals=None):
        self.posts = []
        self.hospitals = hospitals or []

    def post(self, url, json=None, timeout=None, headers=None, **_):
        self.posts.append({"url": url, "json": json, "headers": headers or {}})
        return _Resp({"success": True})

    def get(self, url, timeout=None, **_):
        return _Resp(self.hospitals)

    def events(self):
        return [p["json"]["event"] for p in self.posts if p["url"].endswith("/api/internal/broadcast")]


class _Resp:
    def __init__(self, payload):
        self._payload = payload
        self.status_code = 200

    def json(self):
        return self._payload


@pytest.fixture
def no_network(main_module, monkeypatch):
    fake = _NoNetwork()
    monkeypatch.setattr(main_module, "requests", fake)
    return fake


@pytest.fixture
def client(main_module, no_network):
    from fastapi.testclient import TestClient

    return TestClient(main_module.app)


@pytest.fixture(autouse=True)
def _reset_roadblocks():
    """Roadblocks are module-level state in nexus.py; isolate every test."""
    clear_roadblocks()
    yield
    clear_roadblocks()


# --- builders -------------------------------------------------------------

PUNE = (18.5204, 73.8567)


def make_hospital(id, lat, lng, **overrides):
    fields = dict(
        id=id, name=f"Hospital {id}", lat=lat, lng=lng,
        avail_icu_beds=5, avail_gen_beds=20, avail_ventilators=3, current_load_pct=50,
        has_trauma_centre=False, has_neurosurgery=False, has_cardiac_surgery=False,
        has_cath_lab=False, has_burn_unit=False, has_paediatrics=False,
    )
    fields.update(overrides)
    return Hospital(**fields)


def make_apex(**overrides):
    fields = dict(
        needs_icu=False, needs_ventilator=False, specialist_required="none",
        predicted_severity=3, survivability_score=0.7,
    )
    fields.update(overrides)
    return ApexOutput(**fields)


def make_request(hospitals, patient=PUNE, patient_id="P-1", **apex):
    return RouteRequest(
        patient_id=patient_id, patient_lat=patient[0], patient_lng=patient[1],
        apex_output=make_apex(**apex), hospitals_list=hospitals,
    )


NORMAL_VITALS = dict(
    patient_id="P-TEST", heart_rate=80, systolic_bp=120, diastolic_bp=80, spo2=98.0,
    respiratory_rate=16, temperature=37.0, gcs_score=15, age=45, sex="male",
    chief_complaint="chest pain", mechanism_of_injury="medical",
)
