import { Link } from 'react-router-dom';

const Navbar = () => {
    return (
        <nav className="bg-surface-container-lowest text-on-background p-4 border-b border-outline-variant">
            <div className="container mx-auto flex justify-between items-center">
                <Link to="/" className="text-2xl font-bold text-primary tracking-wider">
                    F1 TELEMETRY
                </Link>
                <div className="space-x-6">
                    <Link to="/" className="hover:text-primary transition-colors text-on-surface">Home</Link>
                    <Link to="/telemetry" className="hover:text-primary transition-colors text-on-surface">Telemetry</Link>
                    <Link to="/replay" className="hover:text-primary transition-colors text-on-surface">2D Replay</Link>
                    <Link to="/history" className="hover:text-primary transition-colors text-on-surface">History</Link>
                </div>
            </div>
        </nav>
    );
};

export default Navbar;
