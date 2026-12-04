"""Text features (chief_complaint, mechanism_of_injury) must be encoded at
prediction time exactly as they were at training time, in every process."""
import importlib
import json
import os
import pickle
import shutil
import subprocess
import sys

import pytest

from generate_training_data import CHIEF_COMPLAINTS, MECHANISMS
from tests.conftest import NORMAL_VITALS

ML_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


@pytest.fixture(scope="module")
def training_encoders(apex_models_dir):
    with open(os.path.join(apex_models_dir, "label_encoders.pkl"), "rb") as f:
        return pickle.load(f)


def encoded(main_module, **overrides):
    df = main_module.preprocess_input(main_module.PatientVitals(**{**NORMAL_VITALS, **overrides}))
    return int(df["cc_encoded"][0]), int(df["moi_encoded"][0])


def test_training_saves_both_feature_encoders(training_encoders):
    assert {"specialist", "chief_complaint", "mechanism_of_injury"} <= set(training_encoders)


@pytest.mark.parametrize("complaint", CHIEF_COMPLAINTS)
def test_chief_complaint_codes_match_training(main_module, training_encoders, complaint):
    expected = int(training_encoders["chief_complaint"].transform([complaint])[0])
    assert encoded(main_module, chief_complaint=complaint)[0] == expected


@pytest.mark.parametrize("mechanism", MECHANISMS)
def test_mechanism_codes_match_training(main_module, training_encoders, mechanism):
    expected = int(training_encoders["mechanism_of_injury"].transform([mechanism])[0])
    assert encoded(main_module, mechanism_of_injury=mechanism)[1] == expected


def test_case_and_surrounding_spaces_do_not_matter(main_module):
    assert encoded(main_module, chief_complaint="  Chest Pain ") == encoded(main_module, chief_complaint="chest pain")


def test_unseen_text_gets_the_fixed_unknown_code(main_module):
    cc, moi = encoded(main_module, chief_complaint="Severe Chest Pain, Radiating to Left Arm",
                      mechanism_of_injury="Medical (Suspected MI)")
    assert (cc, moi) == (main_module.UNKNOWN_CATEGORY, main_module.UNKNOWN_CATEGORY)


def test_same_codes_in_separate_processes_with_different_hash_seeds(apex_models_dir):
    """The old abs(hash(text)) % 5 changed with PYTHONHASHSEED, i.e. on every restart."""
    snippet = (
        "import json, main\n"
        "v = main.PatientVitals(**json.loads(input()))\n"
        "df = main.preprocess_input(v)\n"
        "print(int(df['cc_encoded'][0]), int(df['moi_encoded'][0]))\n"
    )
    vitals = json.dumps({**NORMAL_VITALS, "chief_complaint": "head injury", "mechanism_of_injury": "fall"})
    outputs = set()
    for seed in ("1", "2", "3"):
        env = {**os.environ, "PYTHONHASHSEED": seed, "APEX_MODELS_DIR": apex_models_dir}
        run = subprocess.run([sys.executable, "-c", snippet], input=vitals, capture_output=True,
                             text=True, cwd=ML_DIR, env=env, check=True)
        outputs.add(run.stdout.strip().splitlines()[-1])
    assert len(outputs) == 1


def test_models_saved_without_feature_encoders_still_get_training_codes(apex_models_dir, tmp_path, monkeypatch):
    """Older models/ folders have only the specialist encoder in label_encoders.pkl."""
    old_dir = tmp_path / "old-models"
    shutil.copytree(apex_models_dir, old_dir)
    with open(old_dir / "label_encoders.pkl", "rb") as f:
        full = pickle.load(f)
    with open(old_dir / "label_encoders.pkl", "wb") as f:
        pickle.dump({"specialist": full["specialist"]}, f)

    import main
    monkeypatch.setenv("APEX_MODELS_DIR", str(old_dir))
    old_main = importlib.reload(main)
    try:
        for complaint in CHIEF_COMPLAINTS:
            expected = int(full["chief_complaint"].transform([complaint])[0])
            assert encoded(old_main, chief_complaint=complaint)[0] == expected
    finally:
        monkeypatch.setenv("APEX_MODELS_DIR", apex_models_dir)
        importlib.reload(main)
