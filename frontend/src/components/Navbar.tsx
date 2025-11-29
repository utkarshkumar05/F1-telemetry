import { Link } from 'react-router-dom';

const Navbar = () => {
    return (
        <nav className="bg-gray-900 text-white p-4 shadow-lg">
            <div className="container mx-auto flex justify-between items-center">
                <Link to="/" className="text-2xl font-bold text-red-600 tracking-wider">
                    F1 TELEMETRY
                </Link>
                <div className="space-x-6">
                    <Link to="/" className="hover:text-red-500 transition-colors">Home</Link>
                    <Link to="/telemetry" className="hover:text-red-500 transition-colors">Telemetry</Link>
                    <Link to="/history" className="hover:text-red-500 transition-colors">History</Link>
                </div>
            </div>
        </nav>
    );
};

export default Navbar;
