import React from 'react';
import { Routes, Route, Navigate, Link, useNavigate } from 'react-router-dom';

// Pages
import Login from './pages/Login';
import Register from './pages/Register';
import Dashboard from './pages/Dashboard';
import LearningSession from './pages/LearningSession';

function App() {
  const navigate = useNavigate();
  const hasToken = Boolean(localStorage.getItem('token'));

  const handleLogout = () => {
    localStorage.removeItem('token');
    navigate('/login');
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 font-sans">
      {/* Dark Navbar */}
      <nav className="bg-slate-900/95 border-b border-slate-800 px-6 py-4 flex items-center justify-between">
        <div className="flex items-center gap-6">
          <Link
            to={hasToken ? '/dashboard' : '/login'}
            className="text-xl font-bold tracking-tight text-white flex items-center gap-2"
          >
            <span className="inline-block h-2.5 w-2.5 rounded-full bg-indigo-500" />
            <span>AI Tutor Pro</span>
          </Link>

          {hasToken && (
            <Link
              to="/dashboard"
              className="text-sm font-medium text-slate-300 hover:text-white transition"
            >
              Dashboard
            </Link>
          )}
        </div>

        <div className="flex items-center gap-3">
          {hasToken ? (
            <button
              onClick={handleLogout}
              className="text-sm font-medium px-3.5 py-1.5 rounded-lg bg-slate-800 hover:bg-rose-950/80 text-slate-200 hover:text-rose-300 border border-slate-700 hover:border-rose-800/70 transition cursor-pointer"
            >
              Logout
            </button>
          ) : (
            <Link
              to="/login"
              className="text-sm font-medium px-3.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition"
            >
              Login
            </Link>
          )}
        </div>
      </nav>

      {/* Routes Only (No <Router> wrapper here) */}
      <Routes>
        <Route
          path="/"
          element={<Navigate to={hasToken ? '/dashboard' : '/login'} replace />}
        />
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="/session/:id" element={<LearningSession />} />
      </Routes>
    </div>
  );
}

export default App;

// // src/App.jsx
// import React from 'react';
// import { Routes, Route, Navigate } from 'react-router-dom';

// // Pages
// import Login from './pages/Login';
// import Register from './pages/Register';
// import Dashboard from './pages/Dashboard';
// import LearningSession from './pages/LearningSession';

// function App() {
//   return (
//     <div className="min-h-screen bg-gray-100 text-gray-900 font-sans">
//       {/* Navbar */}
//       <nav className="bg-white shadow-sm p-4 flex justify-between items-center mb-6">
//         <h1 className="text-xl font-bold text-blue-700">AI Tutor Pro</h1>
//         <div>
//           <button 
//             onClick={() => {
//               localStorage.removeItem('token');
//               window.location.href = '/login';
//             }} 
//             className="text-sm text-gray-600 hover:text-red-600"
//           >
//             Logout
//           </button>
//         </div>
//       </nav>

//       {/* Routes Only (No <Router> wrapper here) */}
//       <Routes>
//         <Route path="/" element={<Navigate to="/login" replace />} />
//         <Route path="/login" element={<Login />} />
//         <Route path="/register" element={<Register />} />
//         <Route path="/dashboard" element={<Dashboard />} />
//         <Route path="/session/:id" element={<LearningSession />} />
//       </Routes>
//     </div>
//   );
// }

// export default App;