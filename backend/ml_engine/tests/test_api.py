"""FastAPI endpoints (main.py) through TestClient. APEX models come from the
session fixture (trained on synthetic data); calls to the Node API are faked."""
import pytest

from tests.conftest import NORMAL_VITALS, PUNE, make_apex, make_hospital


def predict(client, **overrides):
    return client.post("/ml/predict", json={**NORMAL_VITALS, **overrides})


class TestPredict:
    def test_valid_vitals_give_200_and_scores_in_range(self, client):
        res = predict(client)
        assert res.status_code == 200
        body = res.json()
        assert set(body) == {
            "needs_icu", "needs_ventilator", "specialist_required",
            "predicted_severity", "survivability_score", "shap_values",
        }
        assert 0.0 <= body["survivability_score"] <= 1.0
        assert body["predicted_severity"] in {1, 2, 3, 4, 5}
        assert isinstance(body["needs_icu"], bool)
        assert len(body["shap_values"]) == 13   # one value per model feature

    @pytest.mark.parametrize("field", ["heart_rate", "spo2", "gcs_score", "age"])
    def test_missing_field_gives_422(self, client, field):
        body = {k: v for k, v in NORMAL_VITALS.items() if k != field}
        assert client.post("/ml/predict", json=body).status_code == 422

    @pytest.mark.parametrize("override", [{"heart_rate": "fast"}, {"spo2": None}, {"gcs_score": [15]}])
    def test_wrong_type_gives_422(self, client, override):
        assert predict(client, **override).status_code == 422

    def test_empty_body_gives_422(self, client):
        assert client.post("/ml/predict", json={}).status_code == 422

    def test_spo2_50_scores_as_more_critical_than_normal(self, client):
        normal = predict(client).json()
        hypoxic = predict(client, spo2=50.0).json()
        assert hypoxic["survivability_score"] < normal["survivability_score"]
        assert hypoxic["predicted_severity"] >= normal["predicted_severity"]

    def test_low_gcs_scores_as_more_critical_than_normal(self, client):
        normal = predict(client).json()
        unconscious = predict(client, gcs_score=6, systolic_bp=85).json()
        assert unconscious["survivability_score"] < normal["survivability_score"]
        assert unconscious["predicted_severity"] > normal["predicted_severity"]

    def test_503_when_models_are_not_loaded(self, client, main_module, monkeypatch):
        monkeypatch.setattr(main_module, "apex_icu", None)
        assert predict(client).status_code == 503


class TestRoute:
    def _body(self):
        hospitals = [make_hospital("near", PUNE[0] + 0.01, PUNE[1]),
                     make_hospital("far", PUNE[0] + 0.1, PUNE[1])]
        return {
            "patient_id": "P-9", "patient_lat": PUNE[0], "patient_lng": PUNE[1],
            "apex_output": make_apex().model_dump(),
            "hospitals_list": [h.model_dump() for h in hospitals],
        }

    def test_route_returns_the_recommendation_and_broadcasts_routing_decision(self, client, no_network):
        res = client.post("/ml/route", json=self._body())
        assert res.status_code == 200
        assert res.json()["recommended_hospital"]["hospital_id"] == "near"
        assert no_network.events() == ["routing:decision"]
        payload = no_network.posts[0]["json"]["payload"]
        assert payload["patient_id"] == "P-9"
        assert payload["routed_to_hospital_id"] == "near"

    def test_route_with_missing_hospitals_gives_422(self, client):
        body = self._body()
        del body["hospitals_list"]
        assert client.post("/ml/route", json=body).status_code == 422


class TestRoadblocks:
    def test_roadblock_is_broadcast_and_can_be_cleared(self, client, no_network):
        res = client.post("/api/roadblock", json={"lat": PUNE[0], "lng": PUNE[1], "radius_km": 1.0})
        assert res.status_code == 200
        assert no_network.events() == ["roadblock:added"]
        assert client.post("/api/clear-roadblocks").json() == {"status": "success"}

    def test_roadblock_with_non_numeric_lat_gives_422(self, client):
        assert client.post("/api/roadblock", json={"lat": "here", "lng": 73.8}).status_code == 422


class TestDispatch:
    def test_dispatch_predicts_routes_and_broadcasts(self, client, no_network):
        no_network.hospitals = [
            {"id": "h-1", "name": "Alpha", "lat": PUNE[0] + 0.01, "lng": PUNE[1]},
            {"id": "h-2", "name": "Beta", "lat": PUNE[0] + 0.2, "lng": PUNE[1]},
        ]
        res = client.post("/api/dispatch", json={"vitals": {"heart_rate": 110, "spo2": 95}, "lat": PUNE[0], "lng": PUNE[1]})
        assert res.status_code == 200
        body = res.json()
        assert body["status"] == "success", body          # failed with a NameError before the ApexOutput fix
        assert body["hospital_id"] in {"h-1", "h-2"}
        assert "message" in no_network.events()


class TestAnalyzeScene:
    @pytest.mark.parametrize("filename,expected", [("crash_site.jpg", "SEVERE"), ("minor_cut.jpg", "LOW")])
    def test_mock_classifier_uses_filename_hints(self, client, filename, expected):
        res = client.post("/api/analyze-scene", files={"image": (filename, b"\x00" * 200_000, "image/jpeg")})
        assert res.status_code == 200
        assert res.json()["scene_severity"] == expected

    def test_missing_file_gives_422(self, client):
        assert client.post("/api/analyze-scene").status_code == 422
