import { useState, useEffect } from 'react';
import { api } from '../services/api';

const History = () => {
    const [filters, setFilters] = useState({
        season: 2025,
        driver: '',
        constructor: '',
        circuit: ''
    });

    const [filterOptions, setFilterOptions] = useState({
        seasons: [] as number[],
        drivers: [] as any[],
        constructors: [] as any[],
        circuits: [] as any[]
    });

    const [historyData, setHistoryData] = useState<any[]>([]);
    const [standingsData, setStandingsData] = useState<any[]>([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    // Load filter options on mount and when season changes
    useEffect(() => {
        loadFilterOptions();
    }, [filters.season]);

    // Fetch data whenever filters change
    useEffect(() => {
        fetchData();
    }, [filters]);

    const loadFilterOptions = async () => {
        try {
            const [seasons, standings, constructors, circuits] = await Promise.all([
                api.getSeasons(),
                api.getStandings(filters.season),
                api.getHistoryConstructors(filters.season),
                api.getHistoryCircuits(filters.season)
            ]);
            // Build drivers list from standings so only actual season participants appear
            const drivers = standings.map((s: any) => ({
                driverId: s.driverId,
                givenName: s.driverName.split(' ').slice(0, -1).join(' '),
                familyName: s.driverName.split(' ').pop()
            }));
            setFilterOptions({
                seasons,
                drivers,
                constructors,
                circuits
            });
        } catch (err) {
            console.error("Failed to load filter options", err);
        }
    };

    const fetchData = async () => {
        setLoading(true);
        setError(null);
        try {
            // Check if we should show standings (only season selected)
            const showStandings = !filters.driver && !filters.constructor && !filters.circuit;

            if (showStandings) {
                const data = await api.getStandings(filters.season);
                setStandingsData(data);
                setHistoryData([]);
            } else {
                const data = await api.getHistory({
                    season: filters.season,
                    driver: filters.driver || undefined,
                    constructor: filters.constructor || undefined,
                    circuit: filters.circuit || undefined
                });
                setHistoryData(data);
                setStandingsData([]);
            }
        } catch (err) {
            setError('Failed to load data');
        } finally {
            setLoading(false);
        }
    };

    const handleFilterChange = (key: string, value: any) => {
        setFilters(prev => ({ ...prev, [key]: value }));
    };

    const isStandingsView = !filters.driver && !filters.constructor && !filters.circuit;
    const isConstructorOnly = !!filters.constructor && !filters.driver;

    // Get the selected constructor's display name
    const selectedConstructorName = filters.constructor
        ? filterOptions.constructors.find(c => c.constructorId === filters.constructor)?.name || filters.constructor
        : '';

    // Aggregate history data by race when in constructor-only mode
    const aggregatedConstructorData = isConstructorOnly
        ? Object.values(
            historyData.reduce((acc: Record<string, any>, item) => {
                const key = `${item.round}-${item.raceName}`;
                if (!acc[key]) {
                    acc[key] = {
                        round: item.round,
                        date: item.date,
                        raceName: item.raceName,
                        circuit: item.circuit,
                        totalPoints: 0,
                        bestFinish: 999,
                        bestFastestLapTime: '-',
                        bestFastestLapSpeed: '-'
                    };
                }
                acc[key].totalPoints += parseFloat(item.points) || 0;
                const pos = parseInt(item.positionText);
                if (!isNaN(pos) && pos < acc[key].bestFinish) {
                    acc[key].bestFinish = pos;
                }
                if (item.fastestLapTime !== '-' && (acc[key].bestFastestLapTime === '-' || item.fastestLapTime < acc[key].bestFastestLapTime)) {
                    acc[key].bestFastestLapTime = item.fastestLapTime;
                    acc[key].bestFastestLapSpeed = item.fastestLapSpeed;
                }
                return acc;
            }, {})
        )
        : [];

    return (
        <div className="container mx-auto p-6">
            <div className="bg-surface-container p-6 rounded-lg border border-outline-variant mb-8">
                <h1 className="text-3xl font-bold mb-6 text-on-surface">Historical Data</h1>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
                    <div>
                        <label className="block text-sm font-medium text-on-surface-variant mb-1">Season</label>
                        <select
                            className="w-full p-2 bg-surface-container-lowest border border-outline-variant rounded focus:outline-none focus:ring-2 focus:ring-primary text-on-surface"
                            value={filters.season}
                            onChange={(e) => handleFilterChange('season', parseInt(e.target.value))}
                        >
                            {filterOptions.seasons.map(year => (
                                <option key={year} value={year}>{year}</option>
                            ))}
                        </select>
                    </div>

                    <div>
                        <label className="block text-sm font-medium text-on-surface-variant mb-1">Driver</label>
                        <select
                            className="w-full p-2 bg-surface-container-lowest border border-outline-variant rounded focus:outline-none focus:ring-2 focus:ring-primary text-on-surface"
                            value={filters.driver}
                            onChange={(e) => handleFilterChange('driver', e.target.value)}
                        >
                            <option value="">All Drivers</option>
                            {filterOptions.drivers.map(d => (
                                <option key={d.driverId} value={d.driverId}>{d.givenName} {d.familyName}</option>
                            ))}
                        </select>
                    </div>

                    <div>
                        <label className="block text-sm font-medium text-on-surface-variant mb-1">Constructor</label>
                        <select
                            className="w-full p-2 bg-surface-container-lowest border border-outline-variant rounded focus:outline-none focus:ring-2 focus:ring-primary text-on-surface"
                            value={filters.constructor}
                            onChange={(e) => handleFilterChange('constructor', e.target.value)}
                        >
                            <option value="">All Constructors</option>
                            {filterOptions.constructors.map(c => (
                                <option key={c.constructorId} value={c.constructorId}>{c.name}</option>
                            ))}
                        </select>
                    </div>

                    <div>
                        <label className="block text-sm font-medium text-on-surface-variant mb-1">Circuit</label>
                        <select
                            className="w-full p-2 bg-surface-container-lowest border border-outline-variant rounded focus:outline-none focus:ring-2 focus:ring-primary text-on-surface"
                            value={filters.circuit}
                            onChange={(e) => handleFilterChange('circuit', e.target.value)}
                        >
                            <option value="">All Circuits</option>
                            {filterOptions.circuits.map(c => (
                                <option key={c.circuitId} value={c.circuitId}>{c.circuitName}</option>
                            ))}
                        </select>
                    </div>
                </div>

                {error && (
                    <div className="text-error mb-4">{error}</div>
                )}
            </div>

            {loading ? (
                <div className="text-center py-8">Loading...</div>
            ) : (
                <>
                    {isStandingsView && standingsData.length > 0 && (
                        <div className="bg-white p-6 rounded-lg shadow-md">
                            <h2 className="text-xl font-bold mb-4">{filters.season} Driver Standings</h2>
                            <div className="overflow-x-auto">
                                <table className="min-w-full table-auto">
                                    <thead>
                                        <tr className="bg-surface-container-high">
                                            <th className="px-4 py-2 text-left">Pos</th>
                                            <th className="px-4 py-2 text-left">Driver</th>
                                            <th className="px-4 py-2 text-left">Constructor</th>
                                            <th className="px-4 py-2 text-left">Points</th>
                                            <th className="px-4 py-2 text-left">Wins</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {standingsData.map((item, index) => (
                                            <tr key={index} className="border-b border-outline-variant hover:bg-surface-container-high">
                                                <td className="px-4 py-2 font-semibold">{item.position}</td>
                                                <td className="px-4 py-2">
                                                    <span className="font-medium">{item.driverName}</span>
                                                    {item.driverNumber && <span className="text-secondary text-sm ml-2">#{item.driverNumber}</span>}
                                                </td>
                                                <td className="px-4 py-2">{item.constructor}</td>
                                                <td className="px-4 py-2 font-bold">{item.points}</td>
                                                <td className="px-4 py-2">{item.wins}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    )}

                    {!isStandingsView && isConstructorOnly && aggregatedConstructorData.length > 0 && (
                        <div className="bg-white p-6 rounded-lg shadow-md">
                            <h2 className="text-xl font-bold mb-4">{selectedConstructorName} — {filters.season} Race Results</h2>
                            <div className="overflow-x-auto">
                                <table className="min-w-full table-auto">
                                    <thead>
                                        <tr className="bg-surface-container-high">
                                            <th className="px-4 py-2 text-left">Round</th>
                                            <th className="px-4 py-2 text-left">Date</th>
                                            <th className="px-4 py-2 text-left">Grand Prix</th>
                                            <th className="px-4 py-2 text-left">Best Finish</th>
                                            <th className="px-4 py-2 text-left">Points</th>
                                            <th className="px-4 py-2 text-left">Fastest Lap</th>
                                            <th className="px-4 py-2 text-left">Speed (km/h)</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {aggregatedConstructorData.map((item: any, index: number) => (
                                            <tr key={index} className="border-b border-outline-variant hover:bg-surface-container-high">
                                                <td className="px-4 py-2">{item.round}</td>
                                                <td className="px-4 py-2">{item.date}</td>
                                                <td className="px-4 py-2">{item.raceName}</td>
                                                <td className="px-4 py-2">P{item.bestFinish}</td>
                                                <td className="px-4 py-2 font-bold">{item.totalPoints}</td>
                                                <td className="px-4 py-2 font-mono text-sm">{item.bestFastestLapTime}</td>
                                                <td className="px-4 py-2 font-mono text-sm">{item.bestFastestLapSpeed}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                    <tfoot>
                                        <tr className="bg-surface-container-high font-bold">
                                            <td className="px-4 py-2" colSpan={4}>Total</td>
                                            <td className="px-4 py-2">{aggregatedConstructorData.reduce((sum: number, item: any) => sum + item.totalPoints, 0)}</td>
                                            <td className="px-4 py-2" colSpan={2}></td>
                                        </tr>
                                    </tfoot>
                                </table>
                            </div>
                        </div>
                    )}

                    {!isStandingsView && !isConstructorOnly && historyData.length > 0 && (
                        <div className="bg-white p-6 rounded-lg shadow-md">
                            <h2 className="text-xl font-bold mb-4">Race Results</h2>
                            <div className="overflow-x-auto">
                                <table className="min-w-full table-auto">
                                    <thead>
                                        <tr className="bg-surface-container-high">
                                            <th className="px-4 py-2 text-left">Round</th>
                                            <th className="px-4 py-2 text-left">Date</th>
                                            <th className="px-4 py-2 text-left">Grand Prix</th>
                                            <th className="px-4 py-2 text-left">Driver</th>
                                            <th className="px-4 py-2 text-left">Constructor</th>
                                            <th className="px-4 py-2 text-left">Pos</th>
                                            <th className="px-4 py-2 text-left">Pts</th>
                                            <th className="px-4 py-2 text-left">Fastest Lap</th>
                                            <th className="px-4 py-2 text-left">Speed (km/h)</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {historyData.map((item, index) => (
                                            <tr key={index} className="border-b border-outline-variant hover:bg-surface-container-high">
                                                <td className="px-4 py-2">{item.round}</td>
                                                <td className="px-4 py-2">{item.date}</td>
                                                <td className="px-4 py-2">{item.raceName}</td>
                                                <td className="px-4 py-2 font-medium">{item.driver}</td>
                                                <td className="px-4 py-2">{item.constructor}</td>
                                                <td className="px-4 py-2">{item.positionText}</td>
                                                <td className="px-4 py-2">{item.points}</td>
                                                <td className="px-4 py-2 font-mono text-sm">{item.fastestLapTime}</td>
                                                <td className="px-4 py-2 font-mono text-sm">{item.fastestLapSpeed}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    )}

                    {!loading && isStandingsView && standingsData.length === 0 && (
                        <div className="text-center py-8 text-secondary">No standings data available for {filters.season}</div>
                    )}

                    {!loading && !isStandingsView && historyData.length === 0 && aggregatedConstructorData.length === 0 && (
                        <div className="text-center py-8 text-secondary">No race results found for the selected filters</div>
                    )}
                </>
            )}
        </div>
    );
};

export default History;
