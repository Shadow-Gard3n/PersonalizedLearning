import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../api/client';

export default function Dashboard() {
  const [topic, setTopic] = useState('');
  const [goal, setGoal] = useState('');
  const [sessions, setSessions] = useState([]);
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    fetchSessions();
  }, []);

  const fetchSessions = async () => {
    try {
      const response = await api.get('/sessions/');
      setSessions(response.data);
    } catch (err) {
      console.error('Failed to fetch sessions:', err);
    }
  };

  const handleCreateSession = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      const response = await api.post('/sessions/', { topic, learning_goal: goal });
      navigate(`/session/${response.data.id}`);
    } catch (err) {
      console.error('Failed to create session:', err);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 px-4 py-8">
      <div className="max-w-4xl mx-auto space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-slate-800 pb-4">
          <div>
            <h1 className="text-3xl font-bold tracking-tight text-white">Learning Dashboard</h1>
            <p className="text-sm text-slate-400 mt-1">
              Build step-by-step mastery with adaptive lessons, doubt resolution, and notebook grading.
            </p>
          </div>
        </div>

        {/* Create Session Card */}
        <div className="bg-slate-900/90 border border-slate-800 p-6 rounded-xl shadow-xl">
          <h2 className="text-lg font-semibold text-white mb-4">Start a New Topic</h2>
          <form onSubmit={handleCreateSession} className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-slate-300 mb-1.5">
                What do you want to learn?
              </label>
              <input
                type="text"
                required
                className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-lg text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
                placeholder="e.g., Automata Theory, Finite Automata, Pushdown Automata"
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-300 mb-1.5">
                Learning Goal <span className="text-slate-500">(Optional)</span>
              </label>
              <input
                type="text"
                className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-lg text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
                placeholder="e.g., Master DFA/NFA construction and regular expressions"
                value={goal}
                onChange={(e) => setGoal(e.target.value)}
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="inline-flex items-center justify-center bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-medium px-5 py-2.5 rounded-lg transition cursor-pointer"
            >
              {loading ? 'Creating Session...' : 'Create Learning Session'}
            </button>
          </form>
        </div>

        {/* Previous Sessions */}
        <div>
          <h2 className="text-lg font-semibold text-white mb-4">Previous Sessions</h2>

          {sessions.length === 0 ? (
            <div className="bg-slate-900/50 border border-slate-800/80 rounded-xl p-8 text-center text-slate-400 text-sm">
              No sessions yet. Create your first topic above to begin.
            </div>
          ) : (
            <div className="grid gap-3">
              {sessions.map((session) => (
                <div
                  key={session.id}
                  className="p-4 rounded-xl border border-slate-800 bg-slate-900 hover:border-slate-700 transition flex items-center justify-between gap-4"
                >
                  <div>
                    <h3 className="font-semibold text-base text-white">{session.topic}</h3>
                    <div className="flex items-center gap-2 mt-1">
                      <span className="text-xs px-2.5 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700 capitalize">
                        {session.status || 'active'}
                      </span>
                      {session.learning_goal && (
                        <span className="text-xs text-slate-400 truncate max-w-md">
                          {session.learning_goal}
                        </span>
                      )}
                    </div>
                  </div>

                  <button
                    onClick={() => navigate(`/session/${session.id}`)}
                    className="shrink-0 bg-slate-800 hover:bg-indigo-600 text-slate-200 hover:text-white text-sm font-medium px-4 py-2 rounded-lg border border-slate-700 hover:border-indigo-500 transition cursor-pointer"
                  >
                    Continue &rarr;
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// import React, { useState, useEffect } from 'react';
// import { useNavigate } from 'react-router-dom';
// import api from '../api/client';

// export default function Dashboard() {
//   const [topic, setTopic] = useState('');
//   const [goal, setGoal] = useState('');
//   const [sessions, setSessions] = useState([]);
//   const navigate = useNavigate();

//   useEffect(() => {
//     fetchSessions();
//   }, []);

//   const fetchSessions = async () => {
//     try {
//       const response = await api.get('/sessions/');
//       setSessions(response.data);
//     } catch (err) {
//       console.error('Failed to fetch sessions:', err);
//     }
//   };

//   const handleCreateSession = async (e) => {
//     e.preventDefault();
//     try {
//       const response = await api.post('/sessions/', { topic, learning_goal: goal });
//       navigate(`/session/${response.data.id}`);
//     } catch (err) {
//       console.error('Failed to create session:', err);
//     }
//   };

//   return (
//     <div className="max-w-4xl mx-auto p-6">
//       <h1 className="text-3xl font-bold mb-6 text-gray-800">Your Learning Dashboard</h1>
      
//       <div className="bg-white p-6 rounded-lg shadow-md mb-8">
//         <h2 className="text-xl font-semibold mb-4">Start a New Topic</h2>
//         <form onSubmit={handleCreateSession} className="space-y-4">
//           <div>
//             <label className="block text-sm font-medium text-gray-700">What do you want to learn?</label>
//             <input 
//               type="text" 
//               required
//               className="mt-1 w-full p-2 border rounded focus:outline-blue-500"
//               placeholder="e.g., Quantum Physics, Python Decorators, French Revolution"
//               value={topic}
//               onChange={(e) => setTopic(e.target.value)}
//             />
//           </div>
//           <div>
//             <label className="block text-sm font-medium text-gray-700">Goal (Optional)</label>
//             <input 
//               type="text" 
//               className="mt-1 w-full p-2 border rounded focus:outline-blue-500"
//               placeholder="e.g., Prepare for upcoming exam"
//               value={goal}
//               onChange={(e) => setGoal(e.target.value)}
//             />
//           </div>
//           <button type="submit" className="bg-blue-600 text-white px-4 py-2 rounded hover:bg-blue-700">
//             Create Learning Session
//           </button>
//         </form>
//       </div>

//       <div>
//         <h2 className="text-xl font-semibold mb-4">Previous Sessions</h2>
//         <div className="grid gap-4">
//           {sessions.map(session => (
//             <div key={session.id} className="p-4 border rounded shadow-sm bg-gray-50 flex justify-between items-center">
//               <div>
//                 <h3 className="font-bold text-lg">{session.topic}</h3>
//                 <p className="text-sm text-gray-500">Status: {session.status}</p>
//               </div>
//               <button 
//                 onClick={() => navigate(`/session/${session.id}`)}
//                 className="text-blue-600 hover:underline"
//               >
//                 Continue &rarr;
//               </button>
//             </div>
//           ))}
//         </div>
//       </div>
//     </div>
//   );
// }