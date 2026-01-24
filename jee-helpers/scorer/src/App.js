import React, { useState, useEffect, useRef } from 'react';
import './App.css';

const DEFAULT_QUESTION_TYPES = {
  mains: [
    { id: 1, time: 100, score: '+4/-1', label: 'MCQ Single' },
    { id: 2, time: 120, score: '+4/-1', label: 'MCQ Multiple' },
    { id: 3, time: 90, score: '+4/0', label: 'Numerical' },
  ],
  advanced: [
    { id: 4, time: 180, score: '+3/-1', label: 'Single Correct' },
    { id: 5, time: 240, score: '+4/-2', label: 'Multiple Correct' },
    { id: 6, time: 200, score: '+3/0', label: 'Numerical' },
    { id: 7, time: 300, score: '+4/-1', label: 'Paragraph' },
  ],
};

const SUBJECTS = ['Physics', 'Chemistry', 'Mathematics'];

function App() {
  const [currentView, setCurrentView] = useState('home'); // 'home', 'timer', 'analyser'
  const [mode, setMode] = useState('mains');
  const [questionTypes, setQuestionTypes] = useState(DEFAULT_QUESTION_TYPES);
  const [selectedType, setSelectedType] = useState(null);
  const [selectedSubject, setSelectedSubject] = useState('Physics');
  const [showQuestionTypes, setShowQuestionTypes] = useState(true);

  // Paper mode states
  const [paperMode, setPaperMode] = useState(false);
  const [currentQuestionNum, setCurrentQuestionNum] = useState(1);
  const [totalTimer, setTotalTimer] = useState(0);
  const [questionTimer, setQuestionTimer] = useState(0);
  const [isRunning, setIsRunning] = useState(false);
  const [questionLog, setQuestionLog] = useState([]);
  const [showResults, setShowResults] = useState(false);
  const [showEndConfirm, setShowEndConfirm] = useState(false);

  // Modal states
  const [showModal, setShowModal] = useState(false);
  const [customQuestion, setCustomQuestion] = useState({ time: '', score: '', label: '' });

  // Analyser states
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedQuestions, setExpandedQuestions] = useState(new Set());

  const intervalRef = useRef(null);
  const questionStartTime = useRef(0);
  const decisionStartTime = useRef(0);

  useEffect(() => {
    if (isRunning) {
      intervalRef.current = setInterval(() => {
        setTotalTimer(prev => prev + 1);
        setQuestionTimer(prev => {
          if (prev <= 0) return 0;
          return prev - 1;
        });
      }, 1000);
    } else {
      clearInterval(intervalRef.current);
    }

    return () => clearInterval(intervalRef.current);
  }, [isRunning]);

  // Update question timer when type changes during paper
  const handleTypeChange = (type) => {
    if (paperMode) {
      const timeSpentOnThisQuestion = totalTimer - questionStartTime.current;
      const newTimeRemaining = type.time - timeSpentOnThisQuestion;
      setQuestionTimer(newTimeRemaining > 0 ? newTimeRemaining : 0);
    } else {
      setQuestionTimer(type.time);
    }
    setSelectedType(type);
  };

  const startPaper = () => {
    if (!selectedType) {
      alert('Please select a question type first!');
      return;
    }
    setCurrentView('timer');
    setPaperMode(true);
    setShowQuestionTypes(false);
    setCurrentQuestionNum(1);
    setQuestionLog([]);
    setTotalTimer(0);
    setQuestionTimer(selectedType.time);
    setIsRunning(true);
    questionStartTime.current = 0;
    decisionStartTime.current = 0;
    playSound('start');
  };

  const handleQuestionDone = (status) => {
    // status: 'done', 'skip', 'cando'
    const timeTaken = totalTimer - questionStartTime.current;

    // Calculate decision time if status is skip or done without cando
    let finalDecisionTime = decisionStartTime.current > 0
      ? decisionStartTime.current - questionStartTime.current
      : timeTaken;

    const newQuestion = {
      questionNum: currentQuestionNum,
      type: selectedType.label,
      subject: selectedSubject,
      score: selectedType.score,
      timeTaken: timeTaken,
      status: status, // 'done', 'skip', 'cando'
      decisionTime: finalDecisionTime,
      correct: null,
    };

    setQuestionLog(prev => [...prev, newQuestion]);
    setCurrentQuestionNum(prev => prev + 1);
    questionStartTime.current = totalTimer;
    decisionStartTime.current = 0;
    setQuestionTimer(selectedType.time);
    playSound(status === 'skip' ? 'skip' : 'next');
  };

  const handleCanDo = () => {
    if (decisionStartTime.current === 0) {
      decisionStartTime.current = totalTimer;
      playSound('cando');
    }
  };

  const endPaper = () => {
    setShowEndConfirm(false);
    setIsRunning(false);
    setPaperMode(false);
    setShowResults(true);
    setCurrentView('analyser');
    playSound('complete');
  };

  const updateQuestionInLog = (index, field, value) => {
    setQuestionLog(prev => {
      const updated = [...prev];
      updated[index] = { ...updated[index], [field]: value };
      return updated;
    });
  };

  const resetAll = () => {
    setPaperMode(false);
    setShowResults(false);
    setQuestionLog([]);
    setCurrentQuestionNum(1);
    setTotalTimer(0);
    setQuestionTimer(0);
    setIsRunning(false);
    setShowQuestionTypes(true);
    questionStartTime.current = 0;
    decisionStartTime.current = 0;
    setCurrentView('home');
  };

  const addCustomQuestion = () => {
    if (customQuestion.time && customQuestion.score && customQuestion.label) {
      const newQuestion = {
        id: Date.now(),
        time: parseInt(customQuestion.time),
        score: customQuestion.score,
        label: customQuestion.label,
      };

      setQuestionTypes(prev => ({
        ...prev,
        [mode]: [...prev[mode], newQuestion],
      }));

      setCustomQuestion({ time: '', score: '', label: '' });
      setShowModal(false);
      playSound('success');
    }
  };

  const exportToCSV = () => {
    const headers = ['Question#', 'Subject', 'Type', 'Score', 'Time Taken (s)', 'Status', 'Decision Time (s)', 'Result'];
    const rows = questionLog.map(q => [
      q.questionNum,
      q.subject,
      q.type,
      q.score,
      q.timeTaken,
      q.status,
      q.decisionTime || 'N/A',
      q.correct === true ? 'Correct' : q.correct === false ? 'Incorrect' : 'Not Set'
    ]);

    const csvContent = [headers, ...rows]
      .map(row => row.map(cell => `"${cell}"`).join(','))
      .join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `jee-practice-${new Date().toISOString().split('T')[0]}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const importFromCSV = (event) => {
    const file = event.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (e) => {
      const text = e.target.result;
      const lines = text.split('\n').slice(1); // Skip header

      const imported = lines
        .filter(line => line.trim())
        .map((line, index) => {
          const values = line.match(/(".*?"|[^,]+)(?=\s*,|\s*$)/g).map(v => v.replace(/^"|"$/g, ''));
          return {
            questionNum: parseInt(values[0]) || index + 1,
            subject: values[1] || 'Physics',
            type: values[2] || 'MCQ',
            score: values[3] || '+4/-1',
            timeTaken: parseInt(values[4]) || 0,
            status: values[5] || 'done',
            decisionTime: values[6] !== 'N/A' ? parseInt(values[6]) : null,
            correct: values[7] === 'Correct' ? true : values[7] === 'Incorrect' ? false : null,
          };
        });

      setQuestionLog(imported);
      setCurrentView('analyser');
      setShowResults(true);
    };
    reader.readAsText(file);
  };

  const toggleQuestionExpand = (index) => {
    setExpandedQuestions(prev => {
      const newSet = new Set(prev);
      if (newSet.has(index)) {
        newSet.delete(index);
      } else {
        newSet.add(index);
      }
      return newSet;
    });
  };

  const playSound = (type) => {
    try {
      const audioContext = new (window.AudioContext || window.webkitAudioContext)();
      const oscillator = audioContext.createOscillator();
      const gainNode = audioContext.createGain();

      oscillator.connect(gainNode);
      gainNode.connect(audioContext.destination);

      const frequencies = {
        start: 440,
        next: 523,
        skip: 330,
        cando: 587,
        complete: 659,
        success: 523,
      };

      oscillator.frequency.value = frequencies[type] || 440;
      oscillator.type = 'sine';

      gainNode.gain.setValueAtTime(0.1, audioContext.currentTime);
      gainNode.gain.exponentialRampToValueAtTime(0.01, audioContext.currentTime + 0.1);

      oscillator.start(audioContext.currentTime);
      oscillator.stop(audioContext.currentTime + 0.1);
    } catch (e) {
      // Ignore audio errors
    }
  };

  const formatTime = (seconds) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  const calculateStats = () => {
    if (questionLog.length === 0) return {
      avgTime: 0, totalTime: 0, correct: 0, incorrect: 0,
      skipped: 0, canDo: 0, totalScore: 0, avgDecisionTime: 0
    };

    const totalTime = questionLog.reduce((sum, q) => sum + q.timeTaken, 0);
    const avgTime = totalTime / questionLog.length;
    const correct = questionLog.filter(q => q.correct === true).length;
    const incorrect = questionLog.filter(q => q.correct === false).length;
    const skipped = questionLog.filter(q => q.status === 'skip').length;
    const canDo = questionLog.filter(q => q.status === 'cando').length;

    const decisionsWithTime = questionLog.filter(q => q.decisionTime !== null);
    const avgDecisionTime = decisionsWithTime.length > 0
      ? decisionsWithTime.reduce((sum, q) => sum + q.decisionTime, 0) / decisionsWithTime.length
      : 0;

    const totalScore = questionLog.reduce((sum, q) => {
      if (q.correct === true) {
        return sum + parseFloat(q.score.split('/')[0]);
      } else if (q.correct === false) {
        return sum - Math.abs(parseFloat(q.score.split('/')[1]));
      }
      return sum;
    }, 0);

    return { avgTime, totalTime, correct, incorrect, skipped, canDo, totalScore, avgDecisionTime };
  };

  const filteredQuestions = questionLog.filter(q =>
    q.questionNum.toString().includes(searchQuery) ||
    q.subject.toLowerCase().includes(searchQuery.toLowerCase()) ||
    q.type.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const currentQuestions = questionTypes[mode] || [];
  const stats = calculateStats();

  // Home Page
  if (currentView === 'home') {
    return (
      <div className="app">
        <div className="container">
          <header className="app-header">
            <h1 className="app-title">JEE Helper</h1>
            <p className="app-subtitle">Master your JEE preparation with advanced tracking ⚡</p>
          </header>

          <div className="home-cards">
            <div className="home-card glass-card" onClick={() => setCurrentView('timer')}>
              <div className="home-card-icon">⏱️</div>
              <h2 className="home-card-title">JEE Practice Timer</h2>
              <p className="home-card-desc">
                Fine-tune your time management with an intelligent countdown timer.
                Track time spent per question, decision times, and subject-wise efficiency
                in real-time during your practice sessions.
              </p>
              <div className="home-card-badge">Open Timer</div>
            </div>

            <div className="home-card glass-card" onClick={() => setCurrentView('analyser')}>
              <div className="home-card-icon">📈</div>
              <h2 className="home-card-title">TimeSheet Analyser</h2>
              <p className="home-card-desc">
                A powerful analytical tool to review your performance.
                Visualize question-by-question metrics, decision speed,
                and accuracy. Import previous CSV data for long-term progress tracking.
              </p>
              <div className="home-card-badge">Open Analyser</div>
            </div>
          </div>

          <div className="ad-section glass-card">
            <div className="ad-content">
              <h3>Get Advice for Free! 🚀</h3>
              <p>Need guidance on your Future after JEE?
                Have questions about career & economy?
                <br />
                <br />
                Programming and Building Businesses can be learnt without JEE Rank.
              </p>
              <div className="insta-handle">
                <span className="insta-icon">📸</span>
                <a href="https://instagram.com/clear_lens_vision" target="_blank" rel="noopener noreferrer">
                  DM @clear_lens_vision
                </a>
              </div>
              <p className="ad-footer">Reach out to <strong>Omkar</strong> on for free advice and any other questions!</p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // TimeSheet Analyser View
  if (currentView === 'analyser') {
    return (
      <div className="app">
        <div className="container">
          <header className="app-header">
            <button className="back-btn" onClick={() => setCurrentView('home')}>← Home</button>
            <h1 className="app-title">TimeSheet Analyser</h1>
            <p className="app-subtitle">Identify your strengths and weaknesses 📊</p>
          </header>

          {questionLog.length === 0 ? (
            <div className="empty-state glass-card">
              <div className="empty-icon">📁</div>
              <h3>No Session Data</h3>
              <p>Upload a CSV file or start a practice session to see your metrics</p>
              <label className="btn btn-primary" style={{ marginTop: '20px', display: 'inline-block' }}>
                Upload CSV
                <input
                  type="file"
                  accept=".csv"
                  onChange={importFromCSV}
                  style={{ display: 'none' }}
                />
              </label>
            </div>
          ) : (
            <>
              <div className="stats-summary glass-card">
                <div className="stats-grid">
                  <div className="stat-item">
                    <div className="stat-label">Questions</div>
                    <div className="stat-value">{questionLog.length}</div>
                  </div>
                  <div className="stat-item">
                    <div className="stat-label">Total Time</div>
                    <div className="stat-value">{formatTime(stats.totalTime)}</div>
                  </div>
                  <div className="stat-item">
                    <div className="stat-label">Avg Time</div>
                    <div className="stat-value">{formatTime(Math.round(stats.avgTime))}</div>
                  </div>
                  <div className="stat-item">
                    <div className="stat-label">Avg Decision</div>
                    <div className="stat-value">{formatTime(Math.round(stats.avgDecisionTime))}</div>
                  </div>
                  <div className="stat-item">
                    <div className="stat-label">Total Score</div>
                    <div className={`stat-value ${stats.totalScore < 0 ? 'negative' : ''}`}>
                      {stats.totalScore > 0 ? '+' : ''}{stats.totalScore.toFixed(1)}
                    </div>
                  </div>
                  <div className="stat-item">
                    <div className="stat-label">Correct</div>
                    <div className="stat-value success">{stats.correct}</div>
                  </div>
                  <div className="stat-item">
                    <div className="stat-label">Incorrect</div>
                    <div className="stat-value danger">{stats.incorrect}</div>
                  </div>
                  <div className="stat-item">
                    <div className="stat-label">Can Do</div>
                    <div className="stat-value">{stats.canDo}</div>
                  </div>
                </div>
              </div>

              <div className="analyser-actions">
                <input
                  type="text"
                  className="search-input"
                  placeholder="Search by Q#, Subject, or Type..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
                <button className="btn btn-success" onClick={exportToCSV}>
                  📥 Export CSV
                </button>
                <label className="btn btn-outline">
                  📤 Import CSV
                  <input
                    type="file"
                    accept=".csv"
                    onChange={importFromCSV}
                    style={{ display: 'none' }}
                  />
                </label>
              </div>

              <div className="question-log-section">
                <h2 className="section-title">Question Time Card</h2>
                <div className="question-log">
                  {filteredQuestions.map((q, index) => {
                    const actualIndex = questionLog.indexOf(q);
                    const isExpanded = expandedQuestions.has(actualIndex);

                    return (
                      <div key={actualIndex} className="question-log-item glass-card">
                        <div
                          className="question-log-header clickable"
                          onClick={() => toggleQuestionExpand(actualIndex)}
                        >
                          <div className="question-header-left">
                            <span className="question-num">Q{q.questionNum}</span>
                            <span className="question-subject-badge">{q.subject}</span>
                            <span className="decision-time-badge">Decision: {formatTime(q.decisionTime)}</span>
                            {q.status === 'cando' && <span className="cando-badge">✓ Can Do</span>}
                            {q.status === 'skip' && <span className="skip-badge">⏭ Skipped</span>}
                          </div>
                          <div className="question-header-right">
                            <span className="question-time-badge">{formatTime(q.timeTaken)}</span>
                            <span className={`collapse-icon ${isExpanded ? 'open' : ''}`}>▼</span>
                          </div>
                        </div>

                        {isExpanded && (
                          <div className="question-log-details fade-in">
                            <div className="detail-row">
                              <label>Subject:</label>
                              <select
                                value={q.subject}
                                onChange={(e) => updateQuestionInLog(actualIndex, 'subject', e.target.value)}
                                className="detail-select"
                              >
                                {SUBJECTS.map(subj => (
                                  <option key={subj} value={subj}>{subj}</option>
                                ))}
                              </select>
                            </div>

                            <div className="detail-row">
                              <label>Type:</label>
                              <input
                                type="text"
                                value={q.type}
                                onChange={(e) => updateQuestionInLog(actualIndex, 'type', e.target.value)}
                                className="detail-input"
                              />
                            </div>

                            <div className="detail-row">
                              <label>Score:</label>
                              <input
                                type="text"
                                value={q.score}
                                onChange={(e) => updateQuestionInLog(actualIndex, 'score', e.target.value)}
                                className="detail-input"
                              />
                            </div>

                            <div className="detail-row">
                              <label>Decision Time:</label>
                              <span className="detail-value">{formatTime(q.decisionTime)}</span>
                            </div>

                            <div className="detail-row">
                              <label>Result:</label>
                              <div className="result-buttons">
                                <button
                                  className={`result-btn ${q.correct === true ? 'active-correct' : ''}`}
                                  onClick={() => updateQuestionInLog(actualIndex, 'correct', true)}
                                >
                                  ✓ Correct
                                </button>
                                <button
                                  className={`result-btn ${q.correct === false ? 'active-incorrect' : ''}`}
                                  onClick={() => updateQuestionInLog(actualIndex, 'correct', false)}
                                >
                                  ✗ Incorrect
                                </button>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              <button className="btn btn-primary" onClick={resetAll} style={{ width: '100%', marginTop: '24px' }}>
                Start New Session
              </button>
            </>
          )}
        </div>
      </div>
    );
  }

  // Timer App View
  return (
    <div className="app">
      <div className="container">
        <header className="app-header">
          {!paperMode && <button className="back-btn" onClick={() => setCurrentView('home')}>← Back</button>}
          <h1 className="app-title">JEE Timer</h1>
          <p className="app-subtitle">Practice with precision ⚡</p>
        </header>

        <div className="mode-selector">
          <button
            className={`mode-btn ${mode === 'mains' ? 'active' : ''}`}
            onClick={() => setMode('mains')}
          >
            <span>JEE Mains</span>
          </button>
          <button
            className={`mode-btn ${mode === 'advanced' ? 'active' : ''}`}
            onClick={() => setMode('advanced')}
          >
            <span>JEE Advanced</span>
          </button>
        </div>

        {/* Question Type Selection - Collapsible */}
        <div className="question-types">
          <div
            className="section-header"
            onClick={() => setShowQuestionTypes(!showQuestionTypes)}
          >
            <h2 className="section-title">
              {selectedType ? `${selectedType.label} (${selectedType.time}s, ${selectedType.score})` : 'Select Question Type'}
            </h2>
            <span className={`collapse-icon ${showQuestionTypes ? 'open' : ''}`}>▼</span>
          </div>

          {showQuestionTypes && (
            <div className="question-types-content fade-in">
              <div className="question-grid">
                {currentQuestions.map((type) => (
                  <div
                    key={type.id}
                    className={`question-btn ${selectedType?.id === type.id ? 'selected' : ''}`}
                    onClick={() => handleTypeChange(type)}
                  >
                    <div className="question-btn-content">
                      <span className="question-time">{type.time}s</span>
                      <span className="question-score">{type.score}</span>
                      <span className="question-label">{type.label}</span>
                    </div>
                  </div>
                ))}
              </div>
              <button className="add-custom-btn" onClick={() => setShowModal(true)}>
                <span className="add-icon">+</span>
                <span>Add Custom Type</span>
              </button>
            </div>
          )}
        </div>

        {/* Subject Selection */}
        <div className="subject-selector">
          <h2 className="section-title">Subject</h2>
          <div className="subject-buttons">
            {SUBJECTS.map(subject => (
              <button
                key={subject}
                className={`subject-btn ${selectedSubject === subject ? 'active' : ''}`}
                onClick={() => setSelectedSubject(subject)}
              >
                <span>{subject}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Timer Display */}
        {paperMode && (
          <div className="timer-section fade-in">
            <div className="timer-display glass-card">
              <div className="timer-label">
                Question {currentQuestionNum} • {selectedSubject}
              </div>
              <div className={`timer-value ${questionTimer <= 10 ? 'danger' :
                questionTimer <= 30 ? 'warning' : ''
                }`}>
                {formatTime(questionTimer)}
              </div>
              <div className="timer-sublabel">
                Total Time: {formatTime(totalTimer)}
                {decisionStartTime.current > 0 && (
                  <span className="decision-indicator"> • Decision made at {formatTime(decisionStartTime.current - questionStartTime.current)}</span>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Controls */}
        <div className="controls">
          {!paperMode ? (
            <button
              className="btn btn-primary control-btn"
              onClick={startPaper}
              disabled={!selectedType}
            >
              Start Paper
            </button>
          ) : (
            <>
              <button className="btn btn-success control-btn" onClick={() => handleQuestionDone('done')}>
                ✓ Done
              </button>
              <button className="btn btn-primary control-btn" onClick={handleCanDo}>
                {decisionStartTime.current > 0 ? '✓ Marked' : '👍 Can Do'}
              </button>
              <button className="btn btn-secondary control-btn" onClick={() => handleQuestionDone('skip')}>
                ⏭ Skip
              </button>
            </>
          )}
        </div>

        {paperMode && (
          <div className="end-paper-row">
            <button className="btn btn-danger" onClick={() => setShowEndConfirm(true)} style={{ width: '100%' }}>
              End Paper
            </button>
          </div>
        )}

        {/* Current Session Info */}
        {paperMode && questionLog.length > 0 && (
          <div className="session-info glass-card fade-in">
            <h3 className="session-title">Current Session</h3>
            <div className="session-stats">
              <div className="session-stat">
                <span className="session-stat-label">Questions Done:</span>
                <span className="session-stat-value">{questionLog.length}</span>
              </div>
              <div className="session-stat">
                <span className="session-stat-label">Avg Time:</span>
                <span className="session-stat-value">
                  {formatTime(Math.round(questionLog.reduce((sum, q) => sum + q.timeTaken, 0) / questionLog.length))}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* End Confirmation Modal */}
        {showEndConfirm && (
          <div className="modal-overlay" onClick={() => setShowEndConfirm(false)}>
            <div className="modal" onClick={(e) => e.stopPropagation()}>
              <h3 className="modal-title">End Paper?</h3>
              <p style={{ textAlign: 'center', color: 'var(--text-secondary)', marginBottom: '24px' }}>
                Are you sure you want to end the paper? You have completed {questionLog.length} question(s).
              </p>
              <div className="modal-actions">
                <button
                  className="btn btn-outline modal-btn"
                  onClick={() => setShowEndConfirm(false)}
                >
                  Cancel
                </button>
                <button className="btn btn-danger modal-btn" onClick={endPaper}>
                  End Paper
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Custom Question Modal */}
        {showModal && (
          <div className="modal-overlay" onClick={() => setShowModal(false)}>
            <div className="modal" onClick={(e) => e.stopPropagation()}>
              <h3 className="modal-title">Add Custom Question Type</h3>
              <div className="modal-input-group">
                <label className="modal-label">Time (seconds)</label>
                <input
                  type="number"
                  className="modal-input"
                  placeholder="e.g., 120"
                  value={customQuestion.time}
                  onChange={(e) =>
                    setCustomQuestion({ ...customQuestion, time: e.target.value })
                  }
                />
              </div>
              <div className="modal-input-group">
                <label className="modal-label">Score (e.g., +4/-1)</label>
                <input
                  type="text"
                  className="modal-input"
                  placeholder="e.g., +4/-1"
                  value={customQuestion.score}
                  onChange={(e) =>
                    setCustomQuestion({ ...customQuestion, score: e.target.value })
                  }
                />
              </div>
              <div className="modal-input-group">
                <label className="modal-label">Label</label>
                <input
                  type="text"
                  className="modal-input"
                  placeholder="e.g., Custom MCQ"
                  value={customQuestion.label}
                  onChange={(e) =>
                    setCustomQuestion({ ...customQuestion, label: e.target.value })
                  }
                />
              </div>
              <div className="modal-actions">
                <button
                  className="btn btn-outline modal-btn"
                  onClick={() => setShowModal(false)}
                >
                  Cancel
                </button>
                <button className="btn btn-primary modal-btn" onClick={addCustomQuestion}>
                  Add
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default App;
