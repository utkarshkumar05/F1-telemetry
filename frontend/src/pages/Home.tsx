import { Link } from 'react-router-dom';

const Home = () => {
    return (
        <div className="flex flex-col items-center justify-center text-center p-4 min-h-[calc(100vh-64px)]">
            <h1 className="text-5xl font-extrabold text-on-surface mb-6 tracking-tight">
                Welcome to F1 Telemetry
            </h1>
            <p className="text-xl text-on-surface-variant max-w-2xl mb-8">
                Analyze race data, compare driver performance, and explore historical records of Formula 1.
            </p>
            <div className="flex flex-wrap justify-center gap-4">
                <Link to="/telemetry" className="bg-primary text-on-primary px-6 py-3 rounded-lg font-semibold hover:bg-primary-container hover:text-on-primary-container transition-colors shadow-none border border-transparent">
                    Go to Telemetry
                </Link>
                <Link to="/replay" className="bg-surface-container-high text-on-surface border border-outline-variant px-6 py-3 rounded-lg font-semibold hover:bg-surface-bright transition-colors shadow-none">
                    2D Lap Replay
                </Link>
                <Link to="/history" className="bg-transparent text-primary border border-outline-variant px-6 py-3 rounded-lg font-semibold hover:bg-surface-container-high transition-colors shadow-none">
                    View History
                </Link>
            </div>
        </div>
    );
};

export default Home;
