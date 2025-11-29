import fastf1

def test_circuit_info():
    session = fastf1.get_session(2023, 'Bahrain', 'Q')
    session.load(telemetry=True, laps=True, weather=False)
    circuit_info = session.get_circuit_info()
    
    if circuit_info:
        print("Circuit Info Found")
        print(circuit_info.corners)
    else:
        print("No Circuit Info")

if __name__ == "__main__":
    test_circuit_info()
