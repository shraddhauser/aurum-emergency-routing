"""NEXUS single-patient routing (nexus.py). Distances are a simulated
straight-line model (1.5 min/km, +15 min per roadblock), not real road data."""
import pytest

from nexus import add_roadblock, calculate_transit_time_min, clear_roadblocks, route_single_patient
from tests.conftest import PUNE, make_hospital, make_request

A = PUNE
NEAR = (18.5304, 73.8567)   # ~1.1 km north
FAR = (18.6204, 73.8567)    # ~11 km north


class TestTransitTime:
    def test_same_point_gives_the_minimum_of_one_minute(self):
        assert calculate_transit_time_min(*A, *A) == 1

    @pytest.mark.parametrize("b", [NEAR, FAR, (18.40, 73.95)])
    def test_symmetric(self, b):
        assert calculate_transit_time_min(*A, *b) == calculate_transit_time_min(*b, *A)

    def test_farther_is_never_faster(self):
        times = [calculate_transit_time_min(*A, A[0] + d, A[1]) for d in (0, 0.01, 0.05, 0.1, 0.3)]
        assert times == sorted(times)
        assert times[-1] > times[0]

    def test_roadblock_on_the_route_adds_the_detour_penalty(self):
        base = calculate_transit_time_min(*A, *FAR)
        mid = ((A[0] + FAR[0]) / 2, A[1])
        add_roadblock(*mid, radius_km=2.0)
        assert calculate_transit_time_min(*A, *FAR) == base + 15

    def test_roadblock_away_from_the_route_changes_nothing(self):
        base = calculate_transit_time_min(*A, *FAR)
        add_roadblock(18.30, 74.10, radius_km=1.0)
        assert calculate_transit_time_min(*A, *FAR) == base


class TestRouteSinglePatient:
    def test_picks_the_closer_of_two_equal_hospitals(self):
        req = make_request([make_hospital("far", *FAR), make_hospital("near", *NEAR)])
        result = route_single_patient(req)
        assert result["status"] == "success"
        assert result["recommended_hospital"]["hospital_id"] == "near"
        assert len(result["all_scored"]) == 2

    def test_cardiac_patient_goes_to_the_cath_lab_even_if_another_hospital_is_closer(self):
        hospitals = [
            make_hospital("near-no-cath", *NEAR),
            make_hospital("far-cath", *FAR, has_cath_lab=True),
        ]
        result = route_single_patient(make_request(hospitals, specialist_required="cardiologist"))
        assert result["recommended_hospital"]["hospital_id"] == "far-cath"
        assert [h["hospital_id"] for h in result["all_scored"]] == ["far-cath"]

    def test_icu_patient_skips_hospitals_with_no_free_icu_bed(self):
        hospitals = [make_hospital("near-full", *NEAR, avail_icu_beds=0), make_hospital("far", *FAR)]
        result = route_single_patient(make_request(hospitals, needs_icu=True))
        assert result["recommended_hospital"]["hospital_id"] == "far"

    def test_ventilator_patient_skips_hospitals_with_no_free_ventilator(self):
        hospitals = [make_hospital("near", *NEAR, avail_ventilators=0), make_hospital("far", *FAR)]
        result = route_single_patient(make_request(hospitals, needs_ventilator=True))
        assert result["recommended_hospital"]["hospital_id"] == "far"

    def test_no_eligible_hospital_fails_cleanly(self):
        hospitals = [make_hospital("x", *NEAR), make_hospital("y", *FAR)]
        result = route_single_patient(make_request(hospitals, specialist_required="neurosurgeon"))
        assert result == {"status": "failed", "reason": "No hospital meets hard constraints"}

    def test_roadblock_on_the_best_route_changes_the_choice_and_clearing_restores_it(self):
        west = (18.5204, 73.8367)   # ~2.2 km west
        east = (18.5204, 73.8867)   # ~3.3 km east
        hospitals = [make_hospital("west", *west), make_hospital("east", *east)]
        req = make_request(hospitals)

        before = route_single_patient(req)["recommended_hospital"]
        assert before["hospital_id"] == "west"

        add_roadblock((A[0] + west[0]) / 2, (A[1] + west[1]) / 2, radius_km=0.5)
        during = route_single_patient(req)["recommended_hospital"]
        assert during["hospital_id"] == "east"

        clear_roadblocks()
        after = route_single_patient(req)["recommended_hospital"]
        assert after == before
