import uvicorn

if __name__ == "__main__":
    import fastf1
    print(f"FastF1 version: {fastf1.__version__}")
    uvicorn.run("main:app", host="127.0.0.1", port=8001, reload=False)
