"""NEXUS mass-casualty batch routing (route_mce_batch, PuLP/CBC integer program)."""
from collections import Counter

from nexus import BatchRouteRequest, MCEPatient, route_mce_batch
from tests.conftest import PUNE, make_apex, make_hospital


def batch(n, **apex):
    patients = [
        MCEPatient(patient_id=f"P-{i}", patient_lat=PUNE[0] + i * 0.001, patient_lng=PUNE[1],
                   apex_output=make_apex(**apex))
        for i in range(n)
    ]
    return BatchRouteRequest(event_id="MCE-TEST", patients=patients)


def test_more_patients_than_one_hospital_can_take_are_spread_without_exceeding_capacity():
    # The nearest hospital has only 2 ICU beds; 6 ICU patients must spill over.
    hospitals = [
        make_hospital("near", PUNE[0] + 0.005, PUNE[1], avail_icu_beds=2),
        make_hospital("mid", PUNE[0] + 0.03, PUNE[1], avail_icu_beds=3),
        make_hospital("far", PUNE[0] + 0.08, PUNE[1], avail_icu_beds=5),
    ]
    result = route_mce_batch(batch(6, needs_icu=True), hospitals)

    assert result["status"] == "success"
    assignments = result["assignments"]
    assert sorted(a["patient_id"] for a in assignments) == [f"P-{i}" for i in range(6)]  # each exactly once

    per_hospital = Counter(a["hospital_id"] for a in assignments)
    assert len(per_hospital) >= 2                                   # spread out
    capacity = {h.id: h.avail_icu_beds for h in hospitals}
    for hid, count in per_hospital.items():
        assert count <= capacity[hid]                              # never over ICU capacity


def test_general_bed_capacity_is_respected_too():
    hospitals = [
        make_hospital("a", PUNE[0] + 0.005, PUNE[1], avail_gen_beds=1),
        make_hospital("b", PUNE[0] + 0.02, PUNE[1], avail_gen_beds=2),
        make_hospital("c", PUNE[0] + 0.04, PUNE[1], avail_gen_beds=10),
    ]
    result = route_mce_batch(batch(5), hospitals)
    assert result["status"] == "success"
    per_hospital = Counter(a["hospital_id"] for a in result["assignments"])
    for h in hospitals:
        assert per_hospital[h.id] <= h.avail_gen_beds


def test_load_balancing_caps_any_hospital_at_40_percent_of_the_batch():
    hospitals = [make_hospital(h, PUNE[0] + d, PUNE[1], avail_icu_beds=10)
                 for h, d in (("a", 0.002), ("b", 0.05), ("c", 0.09))]
    result = route_mce_batch(batch(5, needs_icu=True), hospitals)
    per_hospital = Counter(a["hospital_id"] for a in result["assignments"])
    assert max(per_hospital.values()) <= int(5 * 0.4)


def test_impossible_batch_fails_cleanly():
    hospitals = [make_hospital("only", PUNE[0] + 0.01, PUNE[1], avail_icu_beds=1)]
    result = route_mce_batch(batch(3, needs_icu=True), hospitals)
    assert result["status"] == "failed"
