import json
import os
from typing import Any, Dict, List, Optional
import unicodedata

BACKEND_DIR = os.path.dirname(os.path.abspath(__file__))
CIRCUITS_DIR = os.path.join(BACKEND_DIR, "data", "circuits")

_loaded_circuits: Optional[List[Dict[str, Any]]] = None


def _normalize(text: str) -> str:
    decomposed = unicodedata.normalize("NFKD", text or "")
    ascii_text = "".join(ch for ch in decomposed if not unicodedata.combining(ch))
    return " ".join(ascii_text.casefold().split())


def _load_all_circuits() -> List[Dict[str, Any]]:
    global _loaded_circuits
    if _loaded_circuits is not None:
        return _loaded_circuits

    circuits: List[Dict[str, Any]] = []
    if os.path.isdir(CIRCUITS_DIR):
        for fname in sorted(os.listdir(CIRCUITS_DIR)):
            if not fname.endswith(".json"):
                continue
            fpath = os.path.join(CIRCUITS_DIR, fname)
            try:
                with open(fpath, "r", encoding="utf-8") as f:
                    data = json.load(f)
                if isinstance(data, dict) and data.get("outline"):
                    circuits.append(data)
            except Exception as e:
                print(f"Failed to load circuit geometry {fname}: {e}")

    _loaded_circuits = circuits
    return circuits


def reload_circuits() -> None:
    """Clear cached static circuits (useful after running export script)."""
    global _loaded_circuits
    _loaded_circuits = None


def find_static_circuit(
    year: int,
    circuit_key: Optional[int] = None,
    location: Optional[str] = None,
    event_name: Optional[str] = None,
) -> Optional[Dict[str, Any]]:
    """Look up a static circuit geometry file matching both circuit identity and layout year range."""
    circuits = _load_all_circuits()
    if not circuits:
        return None

    norm_loc = _normalize(location or "")
    norm_evt = _normalize(event_name or "")

    # 1. Exact circuit_key + layout year match (most specific; authoritative when OpenF1 supplies circuit_key)
    if circuit_key is not None:
        for circuit in circuits:
            y_from = int(circuit.get("year_from", 0))
            y_to = int(circuit.get("year_to", 9999))
            if y_from <= year <= y_to and circuit.get("circuit_key") == circuit_key:
                return circuit
        return None

    # 2. Location / slug / circuit_name match
    for circuit in circuits:
        y_from = int(circuit.get("year_from", 0))
        y_to = int(circuit.get("year_to", 9999))
        if not (y_from <= year <= y_to):
            continue

        candidates = [
            _normalize(circuit.get("location", "")),
            _normalize(circuit.get("slug", "")),
            _normalize(circuit.get("circuit_name", "")),
        ]
        if norm_loc and any(norm_loc == c or norm_loc in c or c in norm_loc for c in candidates if c):
            return circuit

    # 3. Fallback event_name / country match
    for circuit in circuits:
        y_from = int(circuit.get("year_from", 0))
        y_to = int(circuit.get("year_to", 9999))
        if not (y_from <= year <= y_to):
            continue

        candidates = [
            _normalize(circuit.get("location", "")),
            _normalize(circuit.get("slug", "")),
            _normalize(circuit.get("circuit_name", "")),
            _normalize(circuit.get("country", "")),
        ]
        if norm_evt and any(c and (c in norm_evt or norm_evt in c) for c in candidates):
            return circuit

    return None
