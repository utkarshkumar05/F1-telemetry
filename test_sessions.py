import fastf1

def test_sessions():
    # Test a standard weekend
    print("--- Bahrain 2023 (Standard) ---")
    event = fastf1.get_event(2023, "Bahrain")
    print(f"Event: {event.EventName}")
    for i in range(1, 6):
        session_name = getattr(event, f"Session{i}", None)
        print(f"Session{i}: {session_name}")

    # Test a Sprint weekend
    print("\n--- Azerbaijan 2023 (Sprint) ---")
    event = fastf1.get_event(2023, "Azerbaijan")
    print(f"Event: {event.EventName}")
    for i in range(1, 6):
        session_name = getattr(event, f"Session{i}", None)
        print(f"Session{i}: {session_name}")

if __name__ == "__main__":
    test_sessions()
