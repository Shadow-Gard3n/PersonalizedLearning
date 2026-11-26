import React, { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import ReactMarkdown from 'react-markdown';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import 'katex/dist/katex.min.css';
import api from '../api/client';

function MathText({ content, as = 'span' }) {
  const Component = as;
  return (
    <Component>
      <ReactMarkdown
        remarkPlugins={[remarkMath]}
        rehypePlugins={[rehypeKatex]}
        components={as === 'span' ? { p: 'span' } : undefined}
      >
        {content || ''}
      </ReactMarkdown>
    </Component>
  );
}

export default function LearningSession() {
  const { id: sessionId } = useParams();
  const navigate = useNavigate();

  // Core session & lesson state
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [syllabus, setSyllabus] = useState(null);
  const [content, setContent] = useState(null);
  const [showLessonDuringPractice, setShowLessonDuringPractice] = useState(false);

  // Tutor chat state
  const [doubtInput, setDoubtInput] = useState('');
  const [chatHistory, setChatHistory] = useState([]);
  const [askingDoubt, setAskingDoubt] = useState(false);

  // Written problem-solving & vision grading state
  const [questionsReady, setQuestionsReady] = useState(false);
  const [questions, setQuestions] = useState([]);
  const [openHints, setOpenHints] = useState({});
  const [image, setImage] = useState(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState('');
  const [evaluation, setEvaluation] = useState(null);
  const [isFinished, setIsFinished] = useState(false);

  useEffect(() => {
    return () => {
      if (imagePreviewUrl) {
        URL.revokeObjectURL(imagePreviewUrl);
      }
    };
  }, [imagePreviewUrl]);

  const clearSelectedImage = () => {
    if (imagePreviewUrl) {
      URL.revokeObjectURL(imagePreviewUrl);
    }
    setImage(null);
    setImagePreviewUrl('');
  };

  const handleImageChange = (e) => {
    const file = e.target.files?.[0] || null;
    if (imagePreviewUrl) {
      URL.revokeObjectURL(imagePreviewUrl);
    }
    setImage(file);
    setImagePreviewUrl(file ? URL.createObjectURL(file) : '');
  };

  const toggleHint = (idx) => {
    setOpenHints((prev) => ({ ...prev, [idx]: !prev[idx] }));
  };

  // STEP 1: Generate Syllabus & Load First Subtopic
  const startSession = async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const planRes = await api.post(`/learning/${sessionId}/plan`);
      setSyllabus(planRes.data);
      await fetchCurrentContent();
    } catch (err) {
      setErrorMsg(err.response?.data?.detail || 'Failed to generate syllabus.');
    } finally {
      setLoading(false);
    }
  };

  const fetchCurrentContent = async () => {
    const res = await api.post(`/learning/${sessionId}/content`);
    if (res.data.completed) {
      setIsFinished(true);
      return;
    }
    setContent(res.data);
    setQuestionsReady(false);
    setShowLessonDuringPractice(false);
    setQuestions([]);
    setOpenHints({});
    setEvaluation(null);
    clearSelectedImage();
  };

  // STEP 2: Ask Scoped Doubt
  const handleAskDoubt = async (e) => {
    e.preventDefault();
    if (!doubtInput.trim() || askingDoubt) return;

    const currentQuestion = doubtInput.trim();
    const nextHistory = [...chatHistory, { role: 'user', content: currentQuestion }];
    setChatHistory(nextHistory);
    setDoubtInput('');
    setAskingDoubt(true);
    setErrorMsg('');

    try {
      const res = await api.post(`/learning/${sessionId}/doubt`, {
        question: currentQuestion,
        subtopic_title: content.subtopic_title,
        current_material: content.material,
        chat_history: chatHistory,
      });
      setChatHistory([...nextHistory, { role: 'model', content: res.data.answer }]);
    } catch (err) {
      setErrorMsg(err.response?.data?.detail || 'Failed to get an answer from the tutor.');
    } finally {
      setAskingDoubt(false);
    }
  };

  // STEP 3: Generate Written Problem-Solving Questions
  const handleGenerateProblems = async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      await api.post(`/learning/${sessionId}/generate-questions`);
      const qRes = await api.get(`/learning/${sessionId}/questions`);
      const subtopicProblems = qRes.data.filter(
        (q) => q.subtopic_title === content.subtopic_title
      );
      setQuestions(subtopicProblems);
      setOpenHints({});
      setQuestionsReady(true);
      setShowLessonDuringPractice(false);
    } catch (err) {
      setErrorMsg(err.response?.data?.detail || 'Failed to generate problems.');
    } finally {
      setLoading(false);
    }
  };

  // STEP 4: Upload Handwritten Notebook Image for Step-by-Step Grading
  const handleImageUpload = async (e) => {
    e.preventDefault();
    if (!image) return;

    setLoading(true);
    setErrorMsg('');
    const formData = new FormData();
    formData.append('file', image);

    try {
      const res = await api.post(`/learning/${sessionId}/evaluate-upload`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      setEvaluation(res.data);
    } catch (err) {
      setErrorMsg(err.response?.data?.detail || 'Failed to evaluate notebook image.');
    } finally {
      setLoading(false);
    }
  };

  // STEP 5: Advance to Next Subtopic
  const handleNextTopic = async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      await api.post(`/learning/${sessionId}/next`);
      await fetchCurrentContent();
      setChatHistory([]);
    } catch (err) {
      setErrorMsg(err.response?.data?.detail || 'Failed to advance to the next subtopic.');
    } finally {
      setLoading(false);
    }
  };

  const currentStage = !content
    ? '1. Syllabus'
    : !questionsReady
    ? '2. Study & Tutor'
    : !evaluation
    ? '3. Solve & Upload'
    : '4. Feedback & Next';

  if (isFinished) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center px-4">
        <div className="max-w-md w-full bg-slate-900 border border-slate-800 rounded-2xl p-8 text-center shadow-2xl space-y-4">
          <span className="inline-block text-xs font-semibold uppercase tracking-wider px-3 py-1 rounded-full bg-emerald-950 text-emerald-300 border border-emerald-800">
            Completed
          </span>
          <h1 className="text-3xl font-bold text-white">Session Complete</h1>
          <p className="text-sm text-slate-300 leading-relaxed">
            You have worked through every subtopic in this session. Your weak and strong concepts have been saved to your learner profile.
          </p>
          <button
            onClick={() => navigate('/dashboard')}
            className="mt-2 w-full bg-indigo-600 hover:bg-indigo-500 text-white font-medium px-6 py-2.5 rounded-lg transition cursor-pointer"
          >
            Back to Dashboard
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 px-4 py-6">
      <div className="max-w-6xl mx-auto space-y-4">
        {/* Top Stage Bar */}
        <div className="bg-slate-900/80 border border-slate-800 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => navigate('/dashboard')}
              className="text-xs font-medium text-slate-300 hover:text-white bg-slate-800 hover:bg-slate-700 border border-slate-700 px-3 py-1.5 rounded-lg transition cursor-pointer"
            >
              &larr; Dashboard
            </button>
            <span className="text-xs text-slate-400">
              Stage: <strong className="text-indigo-300">{currentStage}</strong>
            </span>
          </div>

          {questionsReady && (
            <button
              type="button"
              onClick={() => setShowLessonDuringPractice((prev) => !prev)}
              className="text-xs font-medium text-indigo-300 hover:text-indigo-200 bg-indigo-950/50 border border-indigo-800/60 px-3 py-1.5 rounded-lg transition cursor-pointer"
            >
              {showLessonDuringPractice ? 'Hide Subtopic Notes' : 'Reference Subtopic Notes'}
            </button>
          )}
        </div>

        {errorMsg && (
          <div className="bg-rose-950/60 border border-rose-800 text-rose-200 px-4 py-3 rounded-xl text-sm flex items-center justify-between gap-4">
            <span>{errorMsg}</span>
            <button
              type="button"
              onClick={() => setErrorMsg('')}
              className="text-xs text-rose-300 hover:text-white cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        <div className="flex flex-col lg:flex-row gap-6">
          {/* LEFT SIDEBAR: Roadmap & Step Controls */}
          <aside className="w-full lg:w-1/3 bg-slate-900 border border-slate-800 p-5 rounded-xl h-fit lg:sticky lg:top-6 shadow-xl space-y-5">
            {!content ? (
              <div className="text-center py-4 space-y-4">
                <div>
                  <h2 className="text-xl font-bold text-white">Ready to Learn?</h2>
                  <p className="text-sm text-slate-400 mt-1.5">
                    Generate a tailored subtopic roadmap and load the first lesson.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={startSession}
                  disabled={loading}
                  className="bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-medium px-4 py-2.5 rounded-lg w-full transition cursor-pointer"
                >
                  {loading ? 'Generating Syllabus...' : 'Generate Syllabus & Start'}
                </button>
              </div>
            ) : (
              <>
                <div>
                  <span className="text-xs font-semibold uppercase tracking-wider text-indigo-400">
                    Active Subtopic
                  </span>
                  <h2 className="text-xl font-bold text-white mt-1">
                    {content.subtopic_title}
                  </h2>
                </div>

                {syllabus?.subtopics?.length > 0 && (
                  <div className="border-t border-slate-800 pt-4">
                    <p className="text-xs font-medium text-slate-400 mb-2.5">Session Roadmap</p>
                    <ul className="space-y-1.5 text-xs">
                      {syllabus.subtopics.map((st, idx) => {
                        const isCurrent = st.title === content.subtopic_title;
                        return (
                          <li
                            key={idx}
                            className={`px-3 py-2 rounded-lg border flex items-center justify-between gap-2 ${
                              isCurrent
                                ? 'bg-indigo-950/70 border-indigo-500/60 text-indigo-200 font-medium'
                                : st.status === 'completed'
                                ? 'bg-emerald-950/30 border-emerald-800/40 text-emerald-300'
                                : 'bg-slate-950/60 border-slate-800 text-slate-400'
                            }`}
                          >
                            <span className="truncate">
                              {idx + 1}. {st.title}
                            </span>
                            <span className="text-[10px] uppercase shrink-0">
                              {isCurrent ? 'Active' : st.status}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}

                <div className="border-t border-slate-800 pt-4 space-y-4">
                  {!questionsReady ? (
                    <button
                      type="button"
                      onClick={handleGenerateProblems}
                      disabled={loading}
                      className="bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white font-medium px-4 py-2.5 rounded-lg w-full transition cursor-pointer"
                    >
                      {loading ? 'Generating Problems...' : 'Start Problem-Solving Practice'}
                    </button>
                  ) : !evaluation ? (
                    <form
                      onSubmit={handleImageUpload}
                      className="bg-slate-950 p-4 border border-slate-800 rounded-xl space-y-3"
                    >
                      <p className="text-sm font-semibold text-white">
                        Upload Handwritten Working
                      </p>
                      <p className="text-xs text-slate-400 leading-relaxed">
                        Write out your full step-by-step derivations, traces, or proofs in your notebook, then upload a clear photo.
                      </p>

                      <input
                        type="file"
                        accept="image/*"
                        onChange={handleImageChange}
                        className="block w-full text-xs text-slate-300 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-medium file:bg-slate-800 file:text-slate-200 hover:file:bg-slate-700 cursor-pointer"
                        required
                      />

                      {imagePreviewUrl && (
                        <div className="relative rounded-lg overflow-hidden border border-slate-800 bg-slate-900">
                          <img
                            src={imagePreviewUrl}
                            alt="Notebook solution preview"
                            className="w-full max-h-48 object-contain"
                          />
                          <button
                            type="button"
                            onClick={clearSelectedImage}
                            className="mt-2 w-full text-xs text-slate-300 hover:text-white bg-slate-800 py-1.5 border-t border-slate-700 cursor-pointer"
                          >
                            Remove Photo
                          </button>
                        </div>
                      )}

                      <button
                        type="submit"
                        disabled={loading || !image}
                        className="bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-medium px-4 py-2.5 rounded-lg w-full text-sm transition cursor-pointer"
                      >
                        {loading ? 'Grading Steps...' : 'Submit Notebook Photo'}
                      </button>
                    </form>
                  ) : (
                    <div className="bg-slate-950 p-4 border border-emerald-700/50 rounded-xl space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="font-bold text-emerald-400 text-base">
                          Score: {evaluation.score}%
                        </h3>
                        <span
                          className={`text-xs px-2.5 py-0.5 rounded-full ${
                            evaluation.is_correct
                              ? 'bg-emerald-950 text-emerald-300 border border-emerald-800'
                              : 'bg-amber-950 text-amber-300 border border-amber-800'
                          }`}
                        >
                          {evaluation.is_correct ? 'Method Sound' : 'Needs Practice'}
                        </span>
                      </div>

                      <div className="text-sm text-slate-300 leading-relaxed prose prose-invert prose-sm max-w-none">
                        <MathText content={evaluation.feedback} as="div" />
                      </div>

                      {evaluation.strong_topics?.length > 0 && (
                        <div className="text-xs text-emerald-300 bg-emerald-950/40 border border-emerald-800/60 p-2.5 rounded-lg">
                          <span className="font-semibold">Understood well:</span>{' '}
                          {evaluation.strong_topics.join(', ')}
                        </div>
                      )}

                      {evaluation.weak_topics?.length > 0 && (
                        <div className="text-xs text-rose-300 bg-rose-950/40 border border-rose-900/60 p-2.5 rounded-lg">
                          <span className="font-semibold">Needs review:</span>{' '}
                          {evaluation.weak_topics.join(', ')}
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={handleNextTopic}
                        disabled={loading}
                        className="bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-medium px-4 py-2.5 rounded-lg w-full transition cursor-pointer"
                      >
                        {loading ? 'Loading Next Topic...' : 'Move to Next Topic →'}
                      </button>
                    </div>
                  )}
                </div>
              </>
            )}
          </aside>

          {/* RIGHT MAIN AREA: Written Problems, Lesson Notes & Scoped Tutor */}
          <main className="w-full lg:w-2/3">
            {content && (
              <div className="space-y-6">
                {/* Written Problem-Solving Questions */}
                {questionsReady && (
                  <section className="bg-slate-900 border border-violet-500/40 rounded-xl p-6 shadow-xl space-y-5">
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 border-b border-slate-800 pb-3">
                      <div>
                        <span className="text-xs font-semibold uppercase tracking-wider text-violet-400">
                          Step-by-Step Problems
                        </span>
                        <h2 className="text-xl font-bold text-white mt-0.5">
                          Solve in Your Notebook
                        </h2>
                      </div>
                      <span className="text-xs text-slate-400">
                        {questions.length} {questions.length === 1 ? 'problem' : 'problems'}
                      </span>
                    </div>

                    {questions.length === 0 ? (
                      <p className="text-sm text-slate-400">
                        No problems found for this subtopic.
                      </p>
                    ) : (
                      <div className="space-y-4">
                        {questions.map((q, qIdx) => (
                          <div
                            key={q.id || qIdx}
                            className="bg-slate-950/90 border border-slate-800 rounded-xl p-4 space-y-3"
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="text-sm font-medium text-white leading-relaxed">
                                <span className="text-violet-400 font-bold mr-2">
                                  Problem {qIdx + 1}.
                                </span>
                                <MathText content={q.prompt} as="span" />
                              </div>
                              <span className="text-[11px] uppercase px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700 shrink-0">
                                {q.difficulty}
                              </span>
                            </div>

                            {q.concept && (
                              <p className="text-xs text-slate-400">
                                Concept: <span className="text-slate-300">{q.concept}</span>
                              </p>
                            )}

                            {q.expected_steps?.length > 0 && (
                              <div className="pt-1">
                                <button
                                  type="button"
                                  onClick={() => toggleHint(qIdx)}
                                  className="text-xs font-medium text-indigo-400 hover:text-indigo-300 cursor-pointer"
                                >
                                  {openHints[qIdx]
                                    ? 'Hide expected checkpoints'
                                    : 'Show expected checkpoints'}
                                </button>

                                {openHints[qIdx] && (
                                  <ul className="mt-2 space-y-1.5 text-xs text-slate-300 bg-slate-900 border border-slate-800 rounded-lg p-3 list-disc list-inside">
                                    {q.expected_steps.map((step, sIdx) => (
                                      <li key={sIdx}>
                                        <MathText content={step} as="span" />
                                      </li>
                                    ))}
                                  </ul>
                                )}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                )}

                {/* Study Material (always shown while studying, toggleable during practice) */}
                {(!questionsReady || showLessonDuringPractice) && (
                  <article className="bg-slate-900 p-6 sm:p-8 border border-slate-800 rounded-xl shadow-xl">
                    <div className="prose prose-invert prose-slate max-w-none prose-headings:text-white prose-p:text-slate-200 prose-li:text-slate-200 prose-strong:text-white prose-code:text-indigo-300 prose-pre:bg-slate-950 prose-pre:border prose-pre:border-slate-800">
                      <MathText content={content.material} as="div" />
                    </div>
                  </article>
                )}

                {/* Interactive Tutor Chat */}
                {!questionsReady && (
                  <section className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden shadow-xl">
                    <div className="bg-slate-800/90 border-b border-slate-700 text-white px-4 py-3 font-semibold text-sm flex items-center justify-between">
                      <span>Ask the AI Tutor</span>
                      <span className="text-xs text-slate-400 font-normal">
                        Scoped to {content.subtopic_title}
                      </span>
                    </div>

                    <div className="h-72 overflow-y-auto p-4 space-y-3 bg-slate-950/70">
                      {chatHistory.length === 0 && (
                        <p className="text-slate-500 text-sm">
                          Stuck on a step or formula in this subtopic? Ask below.
                        </p>
                      )}
                      {chatHistory.map((msg, i) => (
                        <div
                          key={i}
                          className={`p-3.5 rounded-xl max-w-[85%] text-sm ${
                            msg.role === 'user'
                              ? 'bg-indigo-600 text-white ml-auto'
                              : 'bg-slate-800 text-slate-100 border border-slate-700/70 mr-auto'
                          }`}
                        >
                          <MathText content={msg.content} as="div" />
                        </div>
                      ))}
                      {askingDoubt && (
                        <div className="bg-slate-800/70 text-slate-400 border border-slate-800 p-3 rounded-xl max-w-[70%] text-xs">
                          Thinking...
                        </div>
                      )}
                    </div>

                    <form
                      onSubmit={handleAskDoubt}
                      className="p-3 bg-slate-900 border-t border-slate-800 flex gap-2"
                    >
                      <input
                        type="text"
                        value={doubtInput}
                        onChange={(e) => setDoubtInput(e.target.value)}
                        placeholder="Ask about a concept or example in this lesson..."
                        className="flex-1 px-3.5 py-2 bg-slate-950 border border-slate-700 rounded-lg text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                      <button
                        type="submit"
                        disabled={askingDoubt}
                        className="bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-sm font-medium px-4 py-2 rounded-lg transition cursor-pointer"
                      >
                        Ask
                      </button>
                    </form>
                  </section>
                )}
              </div>
            )}
          </main>
        </div>
      </div>
    </div>
  );
}

// import React, { useState } from 'react';
// import { useParams, useNavigate } from 'react-router-dom';
// import ReactMarkdown from 'react-markdown';
// import remarkMath from 'remark-math';
// import rehypeKatex from 'rehype-katex';
// import 'katex/dist/katex.min.css';
// import api from '../api/client';

// export default function LearningSession() {
//   const { id: sessionId } = useParams();
//   const navigate = useNavigate();

//   // State Management
//   const [loading, setLoading] = useState(false);
//   const [syllabus, setSyllabus] = useState(null);
//   const [content, setContent] = useState(null);

//   // Chat & Doubt State
//   const [doubtInput, setDoubtInput] = useState('');
//   const [chatHistory, setChatHistory] = useState([]);
//   const [askingDoubt, setAskingDoubt] = useState(false);

//   // Problem-Solving Assessment State
//   const [questionsReady, setQuestionsReady] = useState(false);
//   const [questions, setQuestions] = useState([]);
//   const [openHints, setOpenHints] = useState({});
//   const [evaluation, setEvaluation] = useState(null);
//   const [image, setImage] = useState(null);
//   const [isFinished, setIsFinished] = useState(false);

//   const toggleHint = (idx) => {
//     setOpenHints((prev) => ({ ...prev, [idx]: !prev[idx] }));
//   };

//   // STEP 1: Generate Roadmap & First Topic
//   const startSession = async () => {
//     setLoading(true);
//     try {
//       const planRes = await api.post(`/learning/${sessionId}/plan`);
//       setSyllabus(planRes.data);
//       await fetchCurrentContent();
//     } catch (err) {
//       console.error('Failed to generate roadmap:', err);
//     } finally {
//       setLoading(false);
//     }
//   };

//   const fetchCurrentContent = async () => {
//     try {
//       const res = await api.post(`/learning/${sessionId}/content`);
//       if (res.data.completed) {
//         setIsFinished(true);
//       } else {
//         setContent(res.data);
//         setQuestionsReady(false);
//         setQuestions([]);
//         setOpenHints({});
//         setEvaluation(null);
//         setImage(null);
//       }
//     } catch (err) {
//       console.error('Failed to fetch content:', err);
//     }
//   };

//   // STEP 2: Ask a Doubt
//   const handleAskDoubt = async (e) => {
//     e.preventDefault();
//     if (!doubtInput.trim() || askingDoubt) return;

//     const currentQuestion = doubtInput;
//     const newChat = [...chatHistory, { role: 'user', content: currentQuestion }];
//     setChatHistory(newChat);
//     setDoubtInput('');
//     setAskingDoubt(true);

//     try {
//       const res = await api.post(`/learning/${sessionId}/doubt`, {
//         question: currentQuestion,
//         subtopic_title: content.subtopic_title,
//         current_material: content.material,
//         chat_history: chatHistory,
//       });
//       setChatHistory([...newChat, { role: 'model', content: res.data.answer }]);
//     } catch (err) {
//       console.error('Failed to resolve doubt:', err);
//     } finally {
//       setAskingDoubt(false);
//     }
//   };

//   // STEP 3: Generate & Fetch Problem-Solving Questions
//   const handleGenerateQuiz = async () => {
//     setLoading(true);
//     try {
//       await api.post(`/learning/${sessionId}/generate-questions`);
//       const qRes = await api.get(`/learning/${sessionId}/questions`);
//       const currentSubtopicQuestions = qRes.data.filter(
//         (q) => q.subtopic_title === content.subtopic_title
//       );
//       setQuestions(currentSubtopicQuestions);
//       setOpenHints({});
//       setQuestionsReady(true);
//     } catch (err) {
//       console.error('Failed to generate problems:', err);
//     } finally {
//       setLoading(false);
//     }
//   };

//   // STEP 4: Submit Handwritten Notebook Image
//   const handleImageUpload = async (e) => {
//     e.preventDefault();
//     if (!image) return;
//     setLoading(true);

//     const formData = new FormData();
//     formData.append('file', image);

//     try {
//       const res = await api.post(`/learning/${sessionId}/evaluate-upload`, formData, {
//         headers: { 'Content-Type': 'multipart/form-data' },
//       });
//       setEvaluation(res.data);
//     } catch (err) {
//       console.error('Failed to evaluate upload:', err);
//     } finally {
//       setLoading(false);
//     }
//   };

//   // STEP 5: Advance to Next Topic
//   const handleNextTopic = async () => {
//     setLoading(true);
//     try {
//       await api.post(`/learning/${sessionId}/next`);
//       await fetchCurrentContent();
//       setChatHistory([]);
//     } catch (err) {
//       console.error('Failed to advance topic:', err);
//     } finally {
//       setLoading(false);
//     }
//   };

//   if (isFinished) {
//     return (
//       <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center px-4">
//         <div className="max-w-md w-full bg-slate-900 border border-slate-800 rounded-2xl p-8 text-center shadow-2xl">
//           <h1 className="text-3xl font-bold text-emerald-400">Session Complete</h1>
//           <p className="mt-3 text-slate-300 text-sm">
//             You have completed all subtopics in this learning session.
//           </p>
//           <button
//             onClick={() => navigate('/dashboard')}
//             className="mt-6 w-full bg-indigo-600 hover:bg-indigo-500 text-white font-medium px-6 py-2.5 rounded-lg transition cursor-pointer"
//           >
//             Back to Dashboard
//           </button>
//         </div>
//       </div>
//     );
//   }

//   return (
//     <div className="min-h-screen bg-slate-950 text-slate-100 px-4 py-6">
//       <div className="max-w-6xl mx-auto flex flex-col lg:flex-row gap-6">
//         {/* LEFT PANEL: Progress & Actions */}
//         <aside className="w-full lg:w-1/3 bg-slate-900 border border-slate-800 p-5 rounded-xl h-fit lg:sticky lg:top-6 shadow-xl">
//           {!content ? (
//             <div className="text-center py-4">
//               <h2 className="text-xl font-bold text-white mb-2">Ready to Learn?</h2>
//               <p className="text-sm text-slate-400 mb-5">
//                 Generate a structured syllabus and load the first subtopic.
//               </p>
//               <button
//                 onClick={startSession}
//                 disabled={loading}
//                 className="bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-medium px-4 py-2.5 rounded-lg w-full transition cursor-pointer"
//               >
//                 {loading ? 'Generating Syllabus...' : 'Generate Syllabus & Start'}
//               </button>
//             </div>
//           ) : (
//             <div>
//               <span className="text-xs font-semibold uppercase tracking-wider text-indigo-400">
//                 Active Subtopic
//               </span>
//               <h2 className="text-xl font-bold text-white mt-1 mb-4">
//                 {content.subtopic_title}
//               </h2>

//               {syllabus?.subtopics?.length > 0 && (
//                 <div className="mb-6 border-t border-slate-800 pt-4">
//                   <p className="text-xs font-medium text-slate-400 mb-2.5">Session Roadmap</p>
//                   <ul className="space-y-1.5 text-xs">
//                     {syllabus.subtopics.map((st, idx) => {
//                       const isCurrent = st.title === content.subtopic_title;
//                       return (
//                         <li
//                           key={idx}
//                           className={`px-3 py-2 rounded-lg border flex items-center justify-between ${
//                             isCurrent
//                               ? 'bg-indigo-950/70 border-indigo-500/60 text-indigo-200 font-medium'
//                               : st.status === 'completed'
//                               ? 'bg-emerald-950/30 border-emerald-800/40 text-emerald-300'
//                               : 'bg-slate-950/60 border-slate-800 text-slate-400'
//                           }`}
//                         >
//                           <span className="truncate pr-2">
//                             {idx + 1}. {st.title}
//                           </span>
//                           <span className="text-[11px] uppercase shrink-0">
//                             {isCurrent ? 'Active' : st.status}
//                           </span>
//                         </li>
//                       );
//                     })}
//                   </ul>
//                 </div>
//               )}

//               <div className="space-y-4">
//                 {!questionsReady ? (
//                   <button
//                     onClick={handleGenerateQuiz}
//                     disabled={loading}
//                     className="bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white font-medium px-4 py-2.5 rounded-lg w-full transition cursor-pointer"
//                   >
//                     {loading ? 'Generating Problems...' : 'Start Problem-Solving Practice'}
//                   </button>
//                 ) : !evaluation ? (
//                   <form
//                     onSubmit={handleImageUpload}
//                     className="bg-slate-950 p-4 border border-slate-800 rounded-xl space-y-3"
//                   >
//                     <p className="text-sm font-semibold text-white">Upload Handwritten Solution</p>
//                     <p className="text-xs text-slate-400 leading-relaxed">
//                       Write out your full solving steps, derivations, or traces in your notebook and upload a clear photo for step-by-step grading.
//                     </p>
//                     <input
//                       type="file"
//                       accept="image/*"
//                       onChange={(e) => setImage(e.target.files[0])}
//                       className="block w-full text-xs text-slate-300 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-medium file:bg-slate-800 file:text-slate-200 hover:file:bg-slate-700 cursor-pointer"
//                       required
//                     />
//                     <button
//                       type="submit"
//                       disabled={loading}
//                       className="bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-medium px-4 py-2 rounded-lg w-full text-sm transition cursor-pointer"
//                     >
//                       {loading ? 'Grading Steps...' : 'Submit Notebook Photo'}
//                     </button>
//                   </form>
//                 ) : (
//                   <div className="bg-slate-950 p-4 border border-emerald-700/50 rounded-xl space-y-2.5">
//                     <div className="flex items-center justify-between">
//                       <h3 className="font-bold text-emerald-400 text-base">
//                         Score: {evaluation.score}%
//                       </h3>
//                       <span
//                         className={`text-xs px-2 py-0.5 rounded-full ${
//                           evaluation.is_correct
//                             ? 'bg-emerald-950 text-emerald-300 border border-emerald-800'
//                             : 'bg-amber-950 text-amber-300 border border-amber-800'
//                         }`}
//                       >
//                         {evaluation.is_correct ? 'Method Sound' : 'Needs Practice'}
//                       </span>
//                     </div>
//                     <div className="text-sm text-slate-300 leading-relaxed prose prose-invert prose-sm max-w-none">
//                       <ReactMarkdown
//                         remarkPlugins={[remarkMath]}
//                         rehypePlugins={[rehypeKatex]}
//                       >
//                         {evaluation.feedback}
//                       </ReactMarkdown>
//                     </div>
//                     {evaluation.strong_topics?.length > 0 && (
//                       <p className="text-xs text-emerald-300 bg-emerald-950/50 border border-emerald-800/60 p-2 rounded-lg">
//                         Understood well: {evaluation.strong_topics.join(', ')}
//                       </p>
//                     )}
//                     {evaluation.weak_topics?.length > 0 && (
//                       <p className="text-xs text-rose-400 bg-rose-950/40 border border-rose-900/50 p-2 rounded-lg">
//                         Review: {evaluation.weak_topics.join(', ')}
//                       </p>
//                     )}
//                     <button
//                       onClick={handleNextTopic}
//                       disabled={loading}
//                       className="mt-2 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-medium px-4 py-2.5 rounded-lg w-full transition cursor-pointer"
//                     >
//                       {loading ? 'Loading...' : 'Move to Next Topic →'}
//                     </button>
//                   </div>
//                 )}
//               </div>
//             </div>
//           )}
//         </aside>

//         {/* RIGHT PANEL: Problem-Solving Questions, Content & Tutor Chat */}
//         <main className="w-full lg:w-2/3">
//           {content && (
//             <div className="space-y-6">
//               {/* Written Problem-Solving Questions Card */}
//               {questionsReady && (
//                 <div className="bg-slate-900 border border-violet-500/40 rounded-xl p-6 shadow-xl space-y-5">
//                   <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 border-b border-slate-800 pb-3">
//                     <div>
//                       <span className="text-xs font-semibold uppercase tracking-wider text-violet-400">
//                         Written Practice
//                       </span>
//                       <h2 className="text-xl font-bold text-white mt-0.5">
//                         Solve Step-by-Step in Your Notebook
//                       </h2>
//                     </div>
//                     <span className="text-xs text-slate-400">
//                       Upload photo of working steps on the left
//                     </span>
//                   </div>

//                   {questions.length === 0 ? (
//                     <p className="text-sm text-slate-400">No problems found for this subtopic.</p>
//                   ) : (
//                     <div className="space-y-4">
//                       {questions.map((q, qIdx) => (
//                         <div
//                           key={q.id || qIdx}
//                           className="bg-slate-950/90 border border-slate-800 rounded-xl p-4 space-y-3"
//                         >
//                           <div className="flex items-start justify-between gap-3">
//                             <div className="text-sm font-medium text-white leading-relaxed">
//                               <span className="text-violet-400 font-bold mr-2">
//                                 Problem {qIdx + 1}.
//                               </span>
//                               <ReactMarkdown
//                                 remarkPlugins={[remarkMath]}
//                                 rehypePlugins={[rehypeKatex]}
//                                 components={{ p: 'span' }}
//                               >
//                                 {q.prompt}
//                               </ReactMarkdown>
//                             </div>
//                             <span className="text-[11px] uppercase px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700 shrink-0">
//                               {q.difficulty}
//                             </span>
//                           </div>

//                           {q.concept && (
//                             <p className="text-xs text-slate-400">
//                               Focus area: <span className="text-slate-300">{q.concept}</span>
//                             </p>
//                           )}

//                           {q.expected_steps?.length > 0 && (
//                             <div className="pt-1">
//                               <button
//                                 type="button"
//                                 onClick={() => toggleHint(qIdx)}
//                                 className="text-xs font-medium text-indigo-400 hover:text-indigo-300 cursor-pointer"
//                               >
//                                 {openHints[qIdx]
//                                   ? 'Hide approach checkpoints'
//                                   : 'Show approach checkpoints'}
//                               </button>

//                               {openHints[qIdx] && (
//                                 <ul className="mt-2 space-y-1 text-xs text-slate-300 bg-slate-900/90 border border-slate-800 rounded-lg p-3 list-disc list-inside">
//                                   {q.expected_steps.map((step, sIdx) => (
//                                     <li key={sIdx}>
//                                       <ReactMarkdown
//                                         remarkPlugins={[remarkMath]}
//                                         rehypePlugins={[rehypeKatex]}
//                                         components={{ p: 'span' }}
//                                       >
//                                         {step}
//                                       </ReactMarkdown>
//                                     </li>
//                                   ))}
//                                 </ul>
//                               )}
//                             </div>
//                           )}
//                         </div>
//                       ))}
//                     </div>
//                   )}
//                 </div>
//               )}

//               {/* Study Material */}
//               <div className="bg-slate-900 p-6 sm:p-8 border border-slate-800 rounded-xl shadow-xl">
//                 <div className="prose prose-invert prose-slate max-w-none prose-headings:text-white prose-p:text-slate-200 prose-li:text-slate-200 prose-strong:text-white prose-code:text-indigo-300 prose-pre:bg-slate-950 prose-pre:border prose-pre:border-slate-800">
//                   <ReactMarkdown
//                     remarkPlugins={[remarkMath]}
//                     rehypePlugins={[rehypeKatex]}
//                   >
//                     {content.material}
//                   </ReactMarkdown>
//                 </div>
//               </div>

//               {/* Interactive Tutor Chat */}
//               {!questionsReady && (
//                 <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden shadow-xl">
//                   <div className="bg-slate-800/90 border-b border-slate-700 text-white px-4 py-3 font-semibold text-sm flex items-center justify-between">
//                     <span>Ask the AI Tutor</span>
//                     <span className="text-xs text-slate-400 font-normal">
//                       Scoped to current topic
//                     </span>
//                   </div>

//                   <div className="h-72 overflow-y-auto p-4 space-y-3 bg-slate-950/70">
//                     {chatHistory.length === 0 && (
//                       <p className="text-slate-500 text-sm">
//                         Have a doubt about this subtopic? Ask below.
//                       </p>
//                     )}
//                     {chatHistory.map((msg, i) => (
//                       <div
//                         key={i}
//                         className={`p-3.5 rounded-xl max-w-[85%] text-sm ${
//                           msg.role === 'user'
//                             ? 'bg-indigo-600 text-white ml-auto'
//                             : 'bg-slate-800 text-slate-100 border border-slate-700/70 mr-auto'
//                         }`}
//                       >
//                         <ReactMarkdown
//                           remarkPlugins={[remarkMath]}
//                           rehypePlugins={[rehypeKatex]}
//                         >
//                           {msg.content}
//                         </ReactMarkdown>
//                       </div>
//                     ))}
//                     {askingDoubt && (
//                       <div className="bg-slate-800/70 text-slate-400 border border-slate-800 p-3 rounded-xl max-w-[70%] text-xs">
//                         Thinking...
//                       </div>
//                     )}
//                   </div>

//                   <form
//                     onSubmit={handleAskDoubt}
//                     className="p-3 bg-slate-900 border-t border-slate-800 flex gap-2"
//                   >
//                     <input
//                       type="text"
//                       value={doubtInput}
//                       onChange={(e) => setDoubtInput(e.target.value)}
//                       placeholder="Ask a question about the current lesson..."
//                       className="flex-1 px-3.5 py-2 bg-slate-950 border border-slate-700 rounded-lg text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
//                     />
//                     <button
//                       type="submit"
//                       disabled={askingDoubt}
//                       className="bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-sm font-medium px-4 py-2 rounded-lg transition cursor-pointer"
//                     >
//                       Ask
//                     </button>
//                   </form>
//                 </div>
//               )}
//             </div>
//           )}
//         </main>
//       </div>
//     </div>
//   );
// }

// import React, { useState } from 'react';
// import { useParams, useNavigate } from 'react-router-dom';
// import ReactMarkdown from 'react-markdown';
// import remarkMath from 'remark-math';
// import rehypeKatex from 'rehype-katex';
// import 'katex/dist/katex.min.css';
// import api from '../api/client';

// export default function LearningSession() {
//   const { id: sessionId } = useParams();
//   const navigate = useNavigate();

//   // State Management
//   const [loading, setLoading] = useState(false);
//   const [syllabus, setSyllabus] = useState(null);
//   const [content, setContent] = useState(null);

//   // Chat & Doubt State
//   const [doubtInput, setDoubtInput] = useState('');
//   const [chatHistory, setChatHistory] = useState([]);
//   const [askingDoubt, setAskingDoubt] = useState(false);

//   // Quiz State
//   const [questionsReady, setQuestionsReady] = useState(false);
//   const [questions, setQuestions] = useState([]);
//   const [evaluation, setEvaluation] = useState(null);
//   const [image, setImage] = useState(null);
//   const [isFinished, setIsFinished] = useState(false);

//   // STEP 1: Generate Roadmap & First Topic
//   const startSession = async () => {
//     setLoading(true);
//     try {
//       const planRes = await api.post(`/learning/${sessionId}/plan`);
//       setSyllabus(planRes.data);
//       await fetchCurrentContent();
//     } catch (err) {
//       console.error('Failed to generate roadmap:', err);
//     } finally {
//       setLoading(false);
//     }
//   };

//   const fetchCurrentContent = async () => {
//     try {
//       const res = await api.post(`/learning/${sessionId}/content`);
//       if (res.data.completed) {
//         setIsFinished(true);
//       } else {
//         setContent(res.data);
//         setQuestionsReady(false);
//         setQuestions([]);
//         setEvaluation(null);
//         setImage(null);
//       }
//     } catch (err) {
//       console.error('Failed to fetch content:', err);
//     }
//   };

//   // STEP 2: Ask a Doubt
//   const handleAskDoubt = async (e) => {
//     e.preventDefault();
//     if (!doubtInput.trim() || askingDoubt) return;

//     const currentQuestion = doubtInput;
//     const newChat = [...chatHistory, { role: 'user', content: currentQuestion }];
//     setChatHistory(newChat);
//     setDoubtInput('');
//     setAskingDoubt(true);

//     try {
//       const res = await api.post(`/learning/${sessionId}/doubt`, {
//         question: currentQuestion,
//         subtopic_title: content.subtopic_title,
//         current_material: content.material,
//         chat_history: chatHistory,
//       });
//       setChatHistory([...newChat, { role: 'model', content: res.data.answer }]);
//     } catch (err) {
//       console.error('Failed to resolve doubt:', err);
//     } finally {
//       setAskingDoubt(false);
//     }
//   };

//   // STEP 3: Generate & Fetch Quiz Questions
//   const handleGenerateQuiz = async () => {
//     setLoading(true);
//     try {
//       await api.post(`/learning/${sessionId}/generate-questions`);
//       const qRes = await api.get(`/learning/${sessionId}/questions`);
//       const currentSubtopicQuestions = qRes.data.filter(
//         (q) => q.subtopic_title === content.subtopic_title
//       );
//       setQuestions(currentSubtopicQuestions);
//       setQuestionsReady(true);
//     } catch (err) {
//       console.error('Failed to generate quiz:', err);
//     } finally {
//       setLoading(false);
//     }
//   };

//   // STEP 4: Submit Notebook Image
//   const handleImageUpload = async (e) => {
//     e.preventDefault();
//     if (!image) return;
//     setLoading(true);

//     const formData = new FormData();
//     formData.append('file', image);

//     try {
//       const res = await api.post(`/learning/${sessionId}/evaluate-upload`, formData, {
//         headers: { 'Content-Type': 'multipart/form-data' },
//       });
//       setEvaluation(res.data);
//     } catch (err) {
//       console.error('Failed to evaluate upload:', err);
//     } finally {
//       setLoading(false);
//     }
//   };

//   // STEP 5: Advance to Next Topic
//   const handleNextTopic = async () => {
//     setLoading(true);
//     try {
//       await api.post(`/learning/${sessionId}/next`);
//       await fetchCurrentContent();
//       setChatHistory([]);
//     } catch (err) {
//       console.error('Failed to advance topic:', err);
//     } finally {
//       setLoading(false);
//     }
//   };

//   if (isFinished) {
//     return (
//       <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center px-4">
//         <div className="max-w-md w-full bg-slate-900 border border-slate-800 rounded-2xl p-8 text-center shadow-2xl">
//           <h1 className="text-3xl font-bold text-emerald-400">Session Complete</h1>
//           <p className="mt-3 text-slate-300 text-sm">
//             You have completed all subtopics in this learning session.
//           </p>
//           <button
//             onClick={() => navigate('/dashboard')}
//             className="mt-6 w-full bg-indigo-600 hover:bg-indigo-500 text-white font-medium px-6 py-2.5 rounded-lg transition cursor-pointer"
//           >
//             Back to Dashboard
//           </button>
//         </div>
//       </div>
//     );
//   }

//   return (
//     <div className="min-h-screen bg-slate-950 text-slate-100 px-4 py-6">
//       <div className="max-w-6xl mx-auto flex flex-col lg:flex-row gap-6">
//         {/* LEFT PANEL: Progress & Actions */}
//         <aside className="w-full lg:w-1/3 bg-slate-900 border border-slate-800 p-5 rounded-xl h-fit lg:sticky lg:top-6 shadow-xl">
//           {!content ? (
//             <div className="text-center py-4">
//               <h2 className="text-xl font-bold text-white mb-2">Ready to Learn?</h2>
//               <p className="text-sm text-slate-400 mb-5">
//                 Generate a structured syllabus and load the first subtopic.
//               </p>
//               <button
//                 onClick={startSession}
//                 disabled={loading}
//                 className="bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-medium px-4 py-2.5 rounded-lg w-full transition cursor-pointer"
//               >
//                 {loading ? 'Generating Syllabus...' : 'Generate Syllabus & Start'}
//               </button>
//             </div>
//           ) : (
//             <div>
//               <span className="text-xs font-semibold uppercase tracking-wider text-indigo-400">
//                 Active Subtopic
//               </span>
//               <h2 className="text-xl font-bold text-white mt-1 mb-4">
//                 {content.subtopic_title}
//               </h2>

//               {syllabus?.subtopics?.length > 0 && (
//                 <div className="mb-6 border-t border-slate-800 pt-4">
//                   <p className="text-xs font-medium text-slate-400 mb-2.5">Session Roadmap</p>
//                   <ul className="space-y-1.5 text-xs">
//                     {syllabus.subtopics.map((st, idx) => {
//                       const isCurrent = st.title === content.subtopic_title;
//                       return (
//                         <li
//                           key={idx}
//                           className={`px-3 py-2 rounded-lg border flex items-center justify-between ${
//                             isCurrent
//                               ? 'bg-indigo-950/70 border-indigo-500/60 text-indigo-200 font-medium'
//                               : st.status === 'completed'
//                               ? 'bg-emerald-950/30 border-emerald-800/40 text-emerald-300'
//                               : 'bg-slate-950/60 border-slate-800 text-slate-400'
//                           }`}
//                         >
//                           <span className="truncate pr-2">
//                             {idx + 1}. {st.title}
//                           </span>
//                           <span className="text-[11px] uppercase shrink-0">
//                             {isCurrent ? 'Active' : st.status}
//                           </span>
//                         </li>
//                       );
//                     })}
//                   </ul>
//                 </div>
//               )}

//               <div className="space-y-4">
//                 {!questionsReady ? (
//                   <button
//                     onClick={handleGenerateQuiz}
//                     disabled={loading}
//                     className="bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white font-medium px-4 py-2.5 rounded-lg w-full transition cursor-pointer"
//                   >
//                     {loading ? 'Preparing Quiz...' : 'I Am Ready for the Quiz'}
//                   </button>
//                 ) : !evaluation ? (
//                   <form
//                     onSubmit={handleImageUpload}
//                     className="bg-slate-950 p-4 border border-slate-800 rounded-xl space-y-3"
//                   >
//                     <p className="text-sm font-semibold text-white">Upload Notebook Answer</p>
//                     <p className="text-xs text-slate-400">
//                       Write your answers (e.g. Q1: B, Q2: A...) on paper and upload a clear photo.
//                     </p>
//                     <input
//                       type="file"
//                       accept="image/*"
//                       onChange={(e) => setImage(e.target.files[0])}
//                       className="block w-full text-xs text-slate-300 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-medium file:bg-slate-800 file:text-slate-200 hover:file:bg-slate-700 cursor-pointer"
//                       required
//                     />
//                     <button
//                       type="submit"
//                       disabled={loading}
//                       className="bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-medium px-4 py-2 rounded-lg w-full text-sm transition cursor-pointer"
//                     >
//                       {loading ? 'Grading...' : 'Submit for Grading'}
//                     </button>
//                   </form>
//                 ) : (
//                   <div className="bg-slate-950 p-4 border border-emerald-700/50 rounded-xl space-y-2.5">
//                     <div className="flex items-center justify-between">
//                       <h3 className="font-bold text-emerald-400 text-base">
//                         Score: {evaluation.score}%
//                       </h3>
//                       <span
//                         className={`text-xs px-2 py-0.5 rounded-full ${
//                           evaluation.is_correct
//                             ? 'bg-emerald-950 text-emerald-300 border border-emerald-800'
//                             : 'bg-amber-950 text-amber-300 border border-amber-800'
//                         }`}
//                       >
//                         {evaluation.is_correct ? 'Passed' : 'Needs Practice'}
//                       </span>
//                     </div>
//                     <p className="text-sm text-slate-300 leading-relaxed">{evaluation.feedback}</p>
//                     {evaluation.weak_topics?.length > 0 && (
//                       <p className="text-xs text-rose-400 bg-rose-950/40 border border-rose-900/50 p-2 rounded-lg">
//                         Review: {evaluation.weak_topics.join(', ')}
//                       </p>
//                     )}
//                     <button
//                       onClick={handleNextTopic}
//                       disabled={loading}
//                       className="mt-2 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-medium px-4 py-2.5 rounded-lg w-full transition cursor-pointer"
//                     >
//                       {loading ? 'Loading...' : 'Move to Next Topic →'}
//                     </button>
//                   </div>
//                 )}
//               </div>
//             </div>
//           )}
//         </aside>

//         {/* RIGHT PANEL: Content, Quiz Questions & Tutor Chat */}
//         <main className="w-full lg:w-2/3">
//           {content && (
//             <div className="space-y-6">
//               {/* Generated Quiz Questions Card */}
//               {questionsReady && (
//                 <div className="bg-slate-900 border border-violet-500/40 rounded-xl p-6 shadow-xl space-y-5">
//                   <div className="flex items-center justify-between border-b border-slate-800 pb-3">
//                     <div>
//                       <span className="text-xs font-semibold uppercase tracking-wider text-violet-400">
//                         Subtopic Assessment
//                       </span>
//                       <h2 className="text-xl font-bold text-white mt-0.5">
//                         Practice Questions
//                       </h2>
//                     </div>
//                     <span className="text-xs text-slate-400">
//                       Solve in your notebook &amp; upload on the left
//                     </span>
//                   </div>

//                   {questions.length === 0 ? (
//                     <p className="text-sm text-slate-400">No questions found for this subtopic.</p>
//                   ) : (
//                     <div className="space-y-4">
//                       {questions.map((q, qIdx) => (
//                         <div
//                           key={q.id || qIdx}
//                           className="bg-slate-950/90 border border-slate-800 rounded-xl p-4 space-y-3"
//                         >
//                           <div className="flex items-start justify-between gap-3">
//                             <div className="text-sm font-medium text-white">
//                               <span className="text-violet-400 font-bold mr-2">Q{qIdx + 1}.</span>
//                               <ReactMarkdown
//                                 remarkPlugins={[remarkMath]}
//                                 rehypePlugins={[rehypeKatex]}
//                                 components={{ p: 'span' }}
//                               >
//                                 {q.prompt}
//                               </ReactMarkdown>
//                             </div>
//                             <span className="text-[11px] uppercase px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700 shrink-0">
//                               {q.difficulty}
//                             </span>
//                           </div>

//                           <ul className="grid sm:grid-cols-2 gap-2 pt-1">
//                             {q.options?.map((opt, optIdx) => {
//                               const label = String.fromCharCode(65 + optIdx); // A, B, C, D
//                               return (
//                                 <li
//                                   key={optIdx}
//                                   className="text-xs text-slate-300 bg-slate-900 border border-slate-800/90 px-3 py-2 rounded-lg flex items-start gap-2"
//                                 >
//                                   <span className="font-bold text-indigo-400">{label}.</span>
//                                   <span>
//                                     <ReactMarkdown
//                                       remarkPlugins={[remarkMath]}
//                                       rehypePlugins={[rehypeKatex]}
//                                       components={{ p: 'span' }}
//                                     >
//                                       {opt}
//                                     </ReactMarkdown>
//                                   </span>
//                                 </li>
//                               );
//                             })}
//                           </ul>
//                         </div>
//                       ))}
//                     </div>
//                   )}
//                 </div>
//               )}

//               {/* Study Material */}
//               <div className="bg-slate-900 p-6 sm:p-8 border border-slate-800 rounded-xl shadow-xl">
//                 <div className="prose prose-invert prose-slate max-w-none prose-headings:text-white prose-p:text-slate-200 prose-li:text-slate-200 prose-strong:text-white prose-code:text-indigo-300 prose-pre:bg-slate-950 prose-pre:border prose-pre:border-slate-800">
//                   <ReactMarkdown
//                     remarkPlugins={[remarkMath]}
//                     rehypePlugins={[rehypeKatex]}
//                   >
//                     {content.material}
//                   </ReactMarkdown>
//                 </div>
//               </div>

//               {/* Interactive Tutor Chat */}
//               {!questionsReady && (
//                 <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden shadow-xl">
//                   <div className="bg-slate-800/90 border-b border-slate-700 text-white px-4 py-3 font-semibold text-sm flex items-center justify-between">
//                     <span>Ask the AI Tutor</span>
//                     <span className="text-xs text-slate-400 font-normal">
//                       Scoped to current topic
//                     </span>
//                   </div>

//                   <div className="h-72 overflow-y-auto p-4 space-y-3 bg-slate-950/70">
//                     {chatHistory.length === 0 && (
//                       <p className="text-slate-500 text-sm">
//                         Have a doubt about this subtopic? Ask below.
//                       </p>
//                     )}
//                     {chatHistory.map((msg, i) => (
//                       <div
//                         key={i}
//                         className={`p-3.5 rounded-xl max-w-[85%] text-sm ${
//                           msg.role === 'user'
//                             ? 'bg-indigo-600 text-white ml-auto'
//                             : 'bg-slate-800 text-slate-100 border border-slate-700/70 mr-auto'
//                         }`}
//                       >
//                         <ReactMarkdown
//                           remarkPlugins={[remarkMath]}
//                           rehypePlugins={[rehypeKatex]}
//                         >
//                           {msg.content}
//                         </ReactMarkdown>
//                       </div>
//                     ))}
//                     {askingDoubt && (
//                       <div className="bg-slate-800/70 text-slate-400 border border-slate-800 p-3 rounded-xl max-w-[70%] text-xs">
//                         Thinking...
//                       </div>
//                     )}
//                   </div>

//                   <form
//                     onSubmit={handleAskDoubt}
//                     className="p-3 bg-slate-900 border-t border-slate-800 flex gap-2"
//                   >
//                     <input
//                       type="text"
//                       value={doubtInput}
//                       onChange={(e) => setDoubtInput(e.target.value)}
//                       placeholder="Ask a question about the current lesson..."
//                       className="flex-1 px-3.5 py-2 bg-slate-950 border border-slate-700 rounded-lg text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
//                     />
//                     <button
//                       type="submit"
//                       disabled={askingDoubt}
//                       className="bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-sm font-medium px-4 py-2 rounded-lg transition cursor-pointer"
//                     >
//                       Ask
//                     </button>
//                   </form>
//                 </div>
//               )}
//             </div>
//           )}
//         </main>
//       </div>
//     </div>
//   );
// }

// import React, { useState } from 'react';
// import { useParams, useNavigate } from 'react-router-dom';
// import ReactMarkdown from 'react-markdown';
// import remarkMath from 'remark-math';
// import rehypeKatex from 'rehype-katex';
// import 'katex/dist/katex.min.css';
// import api from '../api/client';

// export default function LearningSession() {
//   const { id: sessionId } = useParams();
//   const navigate = useNavigate();

//   // State Management
//   const [loading, setLoading] = useState(false);
//   const [syllabus, setSyllabus] = useState(null);
//   const [content, setContent] = useState(null);

//   // Chat & Doubt State
//   const [doubtInput, setDoubtInput] = useState('');
//   const [chatHistory, setChatHistory] = useState([]);
//   const [askingDoubt, setAskingDoubt] = useState(false);

//   // Quiz State
//   const [questionsReady, setQuestionsReady] = useState(false);
//   const [evaluation, setEvaluation] = useState(null);
//   const [image, setImage] = useState(null);
//   const [isFinished, setIsFinished] = useState(false);

//   // STEP 1: Generate Roadmap & First Topic
//   const startSession = async () => {
//     setLoading(true);
//     try {
//       const planRes = await api.post(`/learning/${sessionId}/plan`);
//       setSyllabus(planRes.data);
//       await fetchCurrentContent();
//     } catch (err) {
//       console.error('Failed to generate roadmap:', err);
//     } finally {
//       setLoading(false);
//     }
//   };

//   const fetchCurrentContent = async () => {
//     try {
//       const res = await api.post(`/learning/${sessionId}/content`);
//       if (res.data.completed) {
//         setIsFinished(true);
//       } else {
//         setContent(res.data);
//         setQuestionsReady(false);
//         setEvaluation(null);
//         setImage(null);
//       }
//     } catch (err) {
//       console.error('Failed to fetch content:', err);
//     }
//   };

//   // STEP 2: Ask a Doubt
//   const handleAskDoubt = async (e) => {
//     e.preventDefault();
//     if (!doubtInput.trim() || askingDoubt) return;

//     const currentQuestion = doubtInput;
//     const newChat = [...chatHistory, { role: 'user', content: currentQuestion }];
//     setChatHistory(newChat);
//     setDoubtInput('');
//     setAskingDoubt(true);

//     try {
//       const res = await api.post(`/learning/${sessionId}/doubt`, {
//         question: currentQuestion,
//         subtopic_title: content.subtopic_title,
//         current_material: content.material,
//         chat_history: chatHistory,
//       });
//       setChatHistory([...newChat, { role: 'model', content: res.data.answer }]);
//     } catch (err) {
//       console.error('Failed to resolve doubt:', err);
//     } finally {
//       setAskingDoubt(false);
//     }
//   };

//   // STEP 3: Generate Quiz
//   const handleGenerateQuiz = async () => {
//     setLoading(true);
//     try {
//       await api.post(`/learning/${sessionId}/generate-questions`);
//       setQuestionsReady(true);
//     } catch (err) {
//       console.error('Failed to generate quiz:', err);
//     } finally {
//       setLoading(false);
//     }
//   };

//   // STEP 4: Submit Notebook Image
//   const handleImageUpload = async (e) => {
//     e.preventDefault();
//     if (!image) return;
//     setLoading(true);

//     const formData = new FormData();
//     formData.append('file', image);

//     try {
//       const res = await api.post(`/learning/${sessionId}/evaluate-upload`, formData, {
//         headers: { 'Content-Type': 'multipart/form-data' },
//       });
//       setEvaluation(res.data);
//     } catch (err) {
//       console.error('Failed to evaluate upload:', err);
//     } finally {
//       setLoading(false);
//     }
//   };

//   // STEP 5: Advance to Next Topic
//   const handleNextTopic = async () => {
//     setLoading(true);
//     try {
//       await api.post(`/learning/${sessionId}/next`);
//       await fetchCurrentContent();
//       setChatHistory([]);
//     } catch (err) {
//       console.error('Failed to advance topic:', err);
//     } finally {
//       setLoading(false);
//     }
//   };

//   if (isFinished) {
//     return (
//       <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center px-4">
//         <div className="max-w-md w-full bg-slate-900 border border-slate-800 rounded-2xl p-8 text-center shadow-2xl">
//           <h1 className="text-3xl font-bold text-emerald-400">Session Complete</h1>
//           <p className="mt-3 text-slate-300 text-sm">
//             You have completed all subtopics in this learning session.
//           </p>
//           <button
//             onClick={() => navigate('/dashboard')}
//             className="mt-6 w-full bg-indigo-600 hover:bg-indigo-500 text-white font-medium px-6 py-2.5 rounded-lg transition cursor-pointer"
//           >
//             Back to Dashboard
//           </button>
//         </div>
//       </div>
//     );
//   }

//   return (
//     <div className="min-h-screen bg-slate-950 text-slate-100 px-4 py-6">
//       <div className="max-w-6xl mx-auto flex flex-col lg:flex-row gap-6">
//         {/* LEFT PANEL: Progress & Actions */}
//         <aside className="w-full lg:w-1/3 bg-slate-900 border border-slate-800 p-5 rounded-xl h-fit lg:sticky lg:top-6 shadow-xl">
//           {!content ? (
//             <div className="text-center py-4">
//               <h2 className="text-xl font-bold text-white mb-2">Ready to Learn?</h2>
//               <p className="text-sm text-slate-400 mb-5">
//                 Generate a structured syllabus and load the first subtopic.
//               </p>
//               <button
//                 onClick={startSession}
//                 disabled={loading}
//                 className="bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-medium px-4 py-2.5 rounded-lg w-full transition cursor-pointer"
//               >
//                 {loading ? 'Generating Syllabus...' : 'Generate Syllabus & Start'}
//               </button>
//             </div>
//           ) : (
//             <div>
//               <span className="text-xs font-semibold uppercase tracking-wider text-indigo-400">
//                 Active Subtopic
//               </span>
//               <h2 className="text-xl font-bold text-white mt-1 mb-4">
//                 {content.subtopic_title}
//               </h2>

//               {syllabus?.subtopics?.length > 0 && (
//                 <div className="mb-6 border-t border-slate-800 pt-4">
//                   <p className="text-xs font-medium text-slate-400 mb-2.5">Session Roadmap</p>
//                   <ul className="space-y-1.5 text-xs">
//                     {syllabus.subtopics.map((st, idx) => {
//                       const isCurrent = st.title === content.subtopic_title;
//                       return (
//                         <li
//                           key={idx}
//                           className={`px-3 py-2 rounded-lg border flex items-center justify-between ${
//                             isCurrent
//                               ? 'bg-indigo-950/70 border-indigo-500/60 text-indigo-200 font-medium'
//                               : st.status === 'completed'
//                               ? 'bg-emerald-950/30 border-emerald-800/40 text-emerald-300'
//                               : 'bg-slate-950/60 border-slate-800 text-slate-400'
//                           }`}
//                         >
//                           <span className="truncate pr-2">
//                             {idx + 1}. {st.title}
//                           </span>
//                           <span className="text-[11px] uppercase shrink-0">
//                             {isCurrent ? 'Active' : st.status}
//                           </span>
//                         </li>
//                       );
//                     })}
//                   </ul>
//                 </div>
//               )}

//               <div className="space-y-4">
//                 {!questionsReady ? (
//                   <button
//                     onClick={handleGenerateQuiz}
//                     disabled={loading}
//                     className="bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white font-medium px-4 py-2.5 rounded-lg w-full transition cursor-pointer"
//                   >
//                     {loading ? 'Preparing Quiz...' : 'I Am Ready for the Quiz'}
//                   </button>
//                 ) : !evaluation ? (
//                   <form
//                     onSubmit={handleImageUpload}
//                     className="bg-slate-950 p-4 border border-slate-800 rounded-xl space-y-3"
//                   >
//                     <p className="text-sm font-semibold text-white">Upload Notebook Answer</p>
//                     <input
//                       type="file"
//                       accept="image/*"
//                       onChange={(e) => setImage(e.target.files[0])}
//                       className="block w-full text-xs text-slate-300 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-medium file:bg-slate-800 file:text-slate-200 hover:file:bg-slate-700 cursor-pointer"
//                       required
//                     />
//                     <button
//                       type="submit"
//                       disabled={loading}
//                       className="bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-medium px-4 py-2 rounded-lg w-full text-sm transition cursor-pointer"
//                     >
//                       {loading ? 'Grading...' : 'Submit for Grading'}
//                     </button>
//                   </form>
//                 ) : (
//                   <div className="bg-slate-950 p-4 border border-emerald-700/50 rounded-xl space-y-2.5">
//                     <div className="flex items-center justify-between">
//                       <h3 className="font-bold text-emerald-400 text-base">
//                         Score: {evaluation.score}%
//                       </h3>
//                       <span
//                         className={`text-xs px-2 py-0.5 rounded-full ${
//                           evaluation.is_correct
//                             ? 'bg-emerald-950 text-emerald-300 border border-emerald-800'
//                             : 'bg-amber-950 text-amber-300 border border-amber-800'
//                         }`}
//                       >
//                         {evaluation.is_correct ? 'Passed' : 'Needs Practice'}
//                       </span>
//                     </div>
//                     <p className="text-sm text-slate-300 leading-relaxed">{evaluation.feedback}</p>
//                     {evaluation.weak_topics?.length > 0 && (
//                       <p className="text-xs text-rose-400 bg-rose-950/40 border border-rose-900/50 p-2 rounded-lg">
//                         Review: {evaluation.weak_topics.join(', ')}
//                       </p>
//                     )}
//                     <button
//                       onClick={handleNextTopic}
//                       disabled={loading}
//                       className="mt-2 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-medium px-4 py-2.5 rounded-lg w-full transition cursor-pointer"
//                     >
//                       {loading ? 'Loading...' : 'Move to Next Topic →'}
//                     </button>
//                   </div>
//                 )}
//               </div>
//             </div>
//           )}
//         </aside>

//         {/* RIGHT PANEL: Content & Tutor Chat */}
//         <main className="w-full lg:w-2/3">
//           {content && (
//             <div className="space-y-6">
//               {/* Study Material */}
//               <div className="bg-slate-900 p-6 sm:p-8 border border-slate-800 rounded-xl shadow-xl">
//                 <div className="prose prose-invert prose-slate max-w-none prose-headings:text-white prose-p:text-slate-200 prose-li:text-slate-200 prose-strong:text-white prose-code:text-indigo-300 prose-pre:bg-slate-950 prose-pre:border prose-pre:border-slate-800">
//                   <ReactMarkdown
//                     remarkPlugins={[remarkMath]}
//                     rehypePlugins={[rehypeKatex]}
//                   >
//                     {content.material}
//                   </ReactMarkdown>
//                 </div>
//               </div>

//               {/* Interactive Tutor Chat */}
//               {!questionsReady && (
//                 <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden shadow-xl">
//                   <div className="bg-slate-800/90 border-b border-slate-700 text-white px-4 py-3 font-semibold text-sm flex items-center justify-between">
//                     <span>Ask the AI Tutor</span>
//                     <span className="text-xs text-slate-400 font-normal">
//                       Scoped to current topic
//                     </span>
//                   </div>

//                   <div className="h-72 overflow-y-auto p-4 space-y-3 bg-slate-950/70">
//                     {chatHistory.length === 0 && (
//                       <p className="text-slate-500 text-sm">
//                         Have a doubt about this subtopic? Ask below.
//                       </p>
//                     )}
//                     {chatHistory.map((msg, i) => (
//                       <div
//                         key={i}
//                         className={`p-3.5 rounded-xl max-w-[85%] text-sm ${
//                           msg.role === 'user'
//                             ? 'bg-indigo-600 text-white ml-auto'
//                             : 'bg-slate-800 text-slate-100 border border-slate-700/70 mr-auto'
//                         }`}
//                       >
//                         <ReactMarkdown
//                           remarkPlugins={[remarkMath]}
//                           rehypePlugins={[rehypeKatex]}
//                         >
//                           {msg.content}
//                         </ReactMarkdown>
//                       </div>
//                     ))}
//                     {askingDoubt && (
//                       <div className="bg-slate-800/70 text-slate-400 border border-slate-800 p-3 rounded-xl max-w-[70%] text-xs">
//                         Thinking...
//                       </div>
//                     )}
//                   </div>

//                   <form
//                     onSubmit={handleAskDoubt}
//                     className="p-3 bg-slate-900 border-t border-slate-800 flex gap-2"
//                   >
//                     <input
//                       type="text"
//                       value={doubtInput}
//                       onChange={(e) => setDoubtInput(e.target.value)}
//                       placeholder="Ask a question about the current lesson..."
//                       className="flex-1 px-3.5 py-2 bg-slate-950 border border-slate-700 rounded-lg text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
//                     />
//                     <button
//                       type="submit"
//                       disabled={askingDoubt}
//                       className="bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-sm font-medium px-4 py-2 rounded-lg transition cursor-pointer"
//                     >
//                       Ask
//                     </button>
//                   </form>
//                 </div>
//               )}
//             </div>
//           )}
//         </main>
//       </div>
//     </div>
//   );
// }

// import React, { useState } from 'react';
// import { useParams, useNavigate } from 'react-router-dom';
// import ReactMarkdown from 'react-markdown';
// import api from '../api/client';

// export default function LearningSession() {
//   const { id: sessionId } = useParams();
//   const navigate = useNavigate();

//   // State Management
//   const [loading, setLoading] = useState(false);
//   const [syllabus, setSyllabus] = useState(null);
//   const [content, setContent] = useState(null);
  
//   // Chat & Doubt State
//   const [doubtInput, setDoubtInput] = useState('');
//   const [chatHistory, setChatHistory] = useState([]);
  
//   // Quiz State
//   const [questionsReady, setQuestionsReady] = useState(false);
//   const [evaluation, setEvaluation] = useState(null);
//   const [image, setImage] = useState(null);
//   const [isFinished, setIsFinished] = useState(false);

//   // STEP 1: Generate Roadmap & First Topic
//   const startSession = async () => {
//     setLoading(true);
//     try {
//       const planRes = await api.post(`/learning/${sessionId}/plan`);
//       setSyllabus(planRes.data);
//       await fetchCurrentContent();
//     } catch (err) {
//       console.error('Failed to generate roadmap:', err);
//     } finally {
//       setLoading(false);
//     }
//   };

//   const fetchCurrentContent = async () => {
//     try {
//       const res = await api.post(`/learning/${sessionId}/content`);
//       if (res.data.completed) {
//         setIsFinished(true);
//       } else {
//         setContent(res.data);
//         setQuestionsReady(false);
//         setEvaluation(null);
//         setImage(null);
//       }
//     } catch (err) {
//       console.error('Failed to fetch content:', err);
//     }
//   };

//   // STEP 2: Ask a Doubt
//   const handleAskDoubt = async (e) => {
//     e.preventDefault();
//     if (!doubtInput.trim()) return;

//     const newChat = [...chatHistory, { role: 'user', content: doubtInput }];
//     setChatHistory(newChat);
//     setDoubtInput('');

//     try {
//       const res = await api.post(`/learning/${sessionId}/doubt`, {
//         question: doubtInput,
//         subtopic_title: content.subtopic_title,
//         current_material: content.material,
//         chat_history: chatHistory
//       });
//       setChatHistory([...newChat, { role: 'model', content: res.data.answer }]);
//     } catch (err) {
//       console.error('Failed to resolve doubt:', err);
//     }
//   };

//   // STEP 3: Generate Quiz
//   const handleGenerateQuiz = async () => {
//     setLoading(true);
//     try {
//       await api.post(`/learning/${sessionId}/generate-questions`);
//       setQuestionsReady(true);
//     } catch (err) {
//       console.error('Failed to generate quiz:', err);
//     } finally {
//       setLoading(false);
//     }
//   };

//   // STEP 4: Submit Notebook Image
//   const handleImageUpload = async (e) => {
//     e.preventDefault();
//     setLoading(true);
    
//     const formData = new FormData();
//     formData.append('file', image);

//     try {
//       const res = await api.post(`/learning/${sessionId}/evaluate-upload`, formData, {
//         headers: { 'Content-Type': 'multipart/form-data' }
//       });
//       setEvaluation(res.data);
//     } catch (err) {
//       console.error('Failed to evaluate upload:', err);
//     } finally {
//       setLoading(false);
//     }
//   };

//   // STEP 5: Advance to Next Topic
//   const handleNextTopic = async () => {
//     setLoading(true);
//     try {
//       await api.post(`/learning/${sessionId}/next`);
//       await fetchCurrentContent();
//       setChatHistory([]);
//     } catch (err) {
//       console.error('Failed to advance topic:', err);
//     } finally {
//       setLoading(false);
//     }
//   };

//   if (isFinished) {
//     return (
//       <div className="text-center mt-20">
//         <h1 className="text-3xl font-bold text-green-600">Session Complete! 🎉</h1>
//         <p className="mt-4">You have successfully mastered this topic.</p>
//         <button onClick={() => navigate('/dashboard')} className="mt-6 bg-blue-600 text-white px-6 py-2 rounded">
//           Back to Dashboard
//         </button>
//       </div>
//     );
//   }

//   return (
//     <div className="max-w-5xl mx-auto p-4 flex gap-6">
      
//       {/* LEFT PANEL: Progress & Actions */}
//       <div className="w-1/3 bg-gray-50 p-4 border rounded-lg h-fit sticky top-4">
//         {!content ? (
//           <div className="text-center">
//             <h2 className="text-xl font-bold mb-4">Ready to Learn?</h2>
//             <button 
//               onClick={startSession} 
//               disabled={loading}
//               className="bg-blue-600 text-white px-4 py-2 rounded w-full disabled:opacity-50"
//             >
//               {loading ? 'Generating Syllabus...' : 'Generate Syllabus & Start'}
//             </button>
//           </div>
//         ) : (
//           <div>
//             <h2 className="text-xl font-bold mb-2">Current Topic:</h2>
//             <p className="text-blue-700 font-semibold text-lg mb-6">{content.subtopic_title}</p>
            
//             <div className="space-y-4">
//               {!questionsReady ? (
//                 <button 
//                   onClick={handleGenerateQuiz} 
//                   disabled={loading}
//                   className="bg-purple-600 text-white px-4 py-2 rounded w-full disabled:opacity-50"
//                 >
//                   {loading ? 'Preparing Quiz...' : 'I am ready for the Quiz'}
//                 </button>
//               ) : !evaluation ? (
//                 <form onSubmit={handleImageUpload} className="bg-white p-3 border rounded shadow-sm">
//                   <p className="text-sm font-bold mb-2">Upload Notebook Answer</p>
//                   <input 
//                     type="file" 
//                     accept="image/*" 
//                     onChange={(e) => setImage(e.target.files[0])} 
//                     className="mb-2 text-sm w-full"
//                     required
//                   />
//                   <button type="submit" disabled={loading} className="bg-green-600 text-white px-4 py-2 rounded w-full text-sm">
//                     {loading ? 'Grading...' : 'Submit for Grading'}
//                   </button>
//                 </form>
//               ) : (
//                 <div className="bg-green-50 p-4 border border-green-200 rounded">
//                   <h3 className="font-bold text-green-800">Score: {evaluation.score}%</h3>
//                   <p className="text-sm mt-2">{evaluation.feedback}</p>
//                   {evaluation.weak_topics.length > 0 && (
//                     <p className="text-xs text-red-600 mt-2">Needs review: {evaluation.weak_topics.join(', ')}</p>
//                   )}
//                   <button 
//                     onClick={handleNextTopic} 
//                     className="mt-4 bg-blue-600 text-white px-4 py-2 rounded w-full"
//                   >
//                     Move to Next Topic &rarr;
//                   </button>
//                 </div>
//               )}
//             </div>
//           </div>
//         )}
//       </div>

//       {/* RIGHT PANEL: Content & Tutor Chat */}
//       <div className="w-2/3">
//         {content && (
//           <div className="space-y-8">
//             {/* Study Material */}
//             <div className="bg-white p-8 border rounded-lg shadow-sm prose max-w-none">
//               <ReactMarkdown>{content.material}</ReactMarkdown>
//             </div>

//             {/* Interactive Tutor Chat */}
//             {!questionsReady && (
//               <div className="bg-white border rounded-lg overflow-hidden shadow-sm">
//                 <div className="bg-blue-600 text-white p-3 font-bold">Ask the AI Tutor</div>
//                 <div className="h-64 overflow-y-auto p-4 space-y-4 bg-gray-50">
//                   {chatHistory.length === 0 && <p className="text-gray-400 text-sm">Have a doubt about this topic? Ask below!</p>}
//                   {chatHistory.map((msg, i) => (
//                     <div key={i} className={`p-3 rounded-lg max-w-[80%] ${msg.role === 'user' ? 'bg-blue-100 ml-auto' : 'bg-gray-200 mr-auto'}`}>
//                       <ReactMarkdown className="text-sm">{msg.content}</ReactMarkdown>
//                     </div>
//                   ))}
//                 </div>
//                 <form onSubmit={handleAskDoubt} className="p-3 bg-white border-t flex gap-2">
//                   <input 
//                     type="text" 
//                     value={doubtInput}
//                     onChange={(e) => setDoubtInput(e.target.value)}
//                     placeholder="E.g., I don't understand the second paragraph..."
//                     className="flex-1 p-2 border rounded focus:outline-blue-500"
//                   />
//                   <button type="submit" className="bg-blue-600 text-white px-4 py-2 rounded">Ask</button>
//                 </form>
//               </div>
//             )}
//           </div>
//         )}
//       </div>

//     </div>
//   );
// }