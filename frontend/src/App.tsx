import { BrowserRouter as Router, Routes, Route } from 'react-router-dom';
import Navbar from './components/Navbar';
import Home from './pages/Home';
import Telemetry from './pages/Telemetry';
import History from './pages/History';

function App() {
  return (
    <Router>
      <div className="min-h-screen bg-background text-on-background font-sans">
        <Navbar />
        <main>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/telemetry" element={<Telemetry />} />
            <Route path="/history" element={<History />} />
          </Routes>
        </main>
      </div>
    </Router>
  );
}

export default App;
