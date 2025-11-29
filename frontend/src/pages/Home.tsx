const Home = () => {
    return (
        <div className="min-h-screen bg-gray-100 flex flex-col items-center justify-center text-center p-4">
            <h1 className="text-5xl font-extrabold text-gray-900 mb-6">
                Welcome to F1 Telemetry
            </h1>
            <p className="text-xl text-gray-700 max-w-2xl mb-8">
                Analyze race data, compare driver performance, and explore historical records of Formula 1.
            </p>
            <div className="flex space-x-4">
                <a href="/telemetry" className="bg-red-600 text-white px-6 py-3 rounded-lg font-semibold hover:bg-red-700 transition-colors shadow-md">
                    Go to Telemetry
                </a>
                <a href="/history" className="bg-gray-800 text-white px-6 py-3 rounded-lg font-semibold hover:bg-gray-900 transition-colors shadow-md">
                    View History
                </a>
            </div>
        </div>
    );
};

export default Home;
