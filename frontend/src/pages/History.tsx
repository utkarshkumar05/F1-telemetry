import { useState } from 'react';
import { api } from '../services/api';

const History = () => {
    const [filterType, setFilterType] = useState<'driver' | 'constructor' | 'track'>('driver');
    const [historyData, setHistoryData] = useState<any[]>([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const fetchHistory = async () => {
        setLoading(true);
        setError(null);
        try {
            const data = await api.getHistory(filterType);
            setHistoryData(data);
        } catch (err) {
            setError('Failed to load history data');
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="container mx-auto p-6">
            <div className="bg-white p-6 rounded-lg shadow-md mb-8">
                <h1 className="text-3xl font-bold mb-6 text-gray-800">Historical Data</h1>

                <div className="flex gap-4 mb-6">
                    <select
                        className="p-2 border rounded"
                        value={filterType}
                        onChange={(e) => setFilterType(e.target.value as any)}
                    >
                        <option value="driver">By Driver</option>
                        <option value="constructor">By Constructor</option>
                        <option value="track">By Track</option>
                    </select>

                    <button
                        onClick={fetchHistory}
                        disabled={loading}
                        className="bg-red-600 text-white px-6 py-2 rounded-lg font-semibold hover:bg-red-700 disabled:opacity-50"
                    >
                        {loading ? 'Loading...' : 'Search'}
                    </button>
                </div>

                {error && (
                    <div className="text-red-600 mb-4">{error}</div>
                )}
            </div>

            {historyData.length > 0 && (
                <div className="bg-white p-6 rounded-lg shadow-md">
                    <h2 className="text-xl font-bold mb-4">Results</h2>
                    <div className="overflow-x-auto">
                        <table className="min-w-full table-auto">
                            <thead>
                                <tr className="bg-gray-100">
                                    <th className="px-4 py-2 text-left">Year</th>
                                    <th className="px-4 py-2 text-left">Event</th>
                                    <th className="px-4 py-2 text-left">Position</th>
                                    <th className="px-4 py-2 text-left">Points</th>
                                </tr>
                            </thead>
                            <tbody>
                                {historyData.map((item, index) => (
                                    <tr key={index} className="border-b hover:bg-gray-50">
                                        <td className="px-4 py-2">{item.year}</td>
                                        <td className="px-4 py-2">{item.event}</td>
                                        <td className="px-4 py-2">{item.position}</td>
                                        <td className="px-4 py-2">{item.points}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}
        </div>
    );
};

export default History;
