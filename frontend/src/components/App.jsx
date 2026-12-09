import { apiFetch } from '../api';
import React, { useState, useRef, useEffect } from 'react';
import FlowEditor from './FlowEditor';
import BotsList from './BotsList';
import QuizStats from './QuizStats';
import TriviaStats from './TriviaStats';
import LoyaltyProgram from './LoyaltyProgram';
import SourceStatistics from './SourceStatistics';
import Giveaways from './Giveaways';
import config from '../config';

function App() {
  const [selectedBotId, setSelectedBotId] = useState(() => {
    const requested = new URLSearchParams(window.location.search).get('bot');
    return requested && /^\d{1,30}$/.test(requested) ? requested : null;
  });
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState('');
  const [botStatus, setBotStatus] = useState(null);
  const [showStats, setShowStats] = useState(false);
  const [showTriviaStats, setShowTriviaStats] = useState(false);
  const [showLoyalty, setShowLoyalty] = useState(false);
  const [showSourceStats, setShowSourceStats] = useState(false);
  const [showGiveaways, setShowGiveaways] = useState(false);
  const [quizDropdownOpen, setQuizDropdownOpen] = useState(false);
  const [statsDropdownOpen, setStatsDropdownOpen] = useState(false);
  const flowEditorRef = useRef();

  // Функция для получения статуса бота
  const fetchBotStatus = async () => {
    if (!selectedBotId) return;

    try {
      const response = await apiFetch(`${config.API_BASE_URL}/api/bots/${selectedBotId}/status`);
      if (!response.ok) {
        throw new Error('Failed to fetch bot status');
      }
      const data = await response.json();
      setBotStatus(data);
    } catch (err) {
      console.error('Error fetching bot status:', err);
    }
  };

  // Получаем статус бота при выборе
  useEffect(() => {
    if (!selectedBotId) return;
    fetchBotStatus();
  }, [selectedBotId]);

  // Обработчик выбора бота для редактирования
  const handleSelectBot = (botId) => {
    setBotStatus(null);
    setError(null);
    setNotice('');
    setSelectedBotId(botId);
  };

  // Обработчик подключения бота
  const handleSaveBot = async (activate) => {
    if (!selectedBotId) return;

    try {
      setIsLoading(true);
      setError(null);

      setNotice('');
      const editorState = flowEditorRef.current?.getFlowData();
      if (!editorState) throw new Error('Дождитесь загрузки сценария.');
      
      const saveResponse = await apiFetch(`${config.API_BASE_URL}/api/bots/${selectedBotId}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ editorState }),
      });

      if (!saveResponse.ok) {
        const errorData = await saveResponse.json();
        throw new Error(errorData.error || 'Не удалось сохранить сценарий.');
      }

      const { applied } = await saveResponse.json();
      if (activate && !applied) {
        const response = await apiFetch(`${config.API_BASE_URL}/api/bots/${selectedBotId}/activate`, { method: 'POST' });
        if (!response.ok) {
          const errorData = await response.json();
          throw new Error(errorData.error || 'Не удалось запустить бота.');
        }
      }

      if (activate || applied) setBotStatus({ isActive: true, isRunning: true });
      setNotice(activate ? 'Бот запущен.' : applied ? 'Изменения применены.' : 'Сценарий сохранён.');
    } catch (err) {
      console.error('Error connecting bot:', err);
      setError(err.message);
      // В случае ошибки обновляем статус с сервера
      await fetchBotStatus();
    } finally {
      setIsLoading(false);
    }
  };

  // Обработчик остановки бота
  const handleStopBot = async () => {
    if (!selectedBotId) return;

    try {
      setIsLoading(true);
      setError(null);
      setNotice('');

      const response = await apiFetch(`${config.API_BASE_URL}/api/bots/${selectedBotId}/deactivate`, {
        method: 'POST',
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(`Не удалось остановить бота: ${errorData.error || response.statusText}`);
      }

      // Немедленно обновляем статус на "Остановлен"
      setBotStatus({ isActive: false, isRunning: false });
      setNotice('Бот остановлен.');
    } catch (err) {
      console.error('Error stopping bot:', err);
      setError(err.message);
      // В случае ошибки обновляем статус с сервера
      fetchBotStatus();
    } finally {
      setIsLoading(false);
    }
  };

  // Обработчик возврата к списку
  const handleBackToList = () => {
    if (isLoading) return;
    setSelectedBotId(null);
  };

  // Если выбран бот, показываем редактор
  if (selectedBotId) {
    return (
      <div className="app-container">
        <div className="editor-controls">
          <button onClick={handleBackToList} className="editor-button">
            ← Вернуться к списку
          </button>
          {process.env.REACT_APP_STUDIO_ENABLED === '1' && <a className="editor-button"
            href={`/studio/#builder/${encodeURIComponent(selectedBotId)}`}>Новий конструктор</a>}
          <button 
            onClick={() => flowEditorRef.current?.createBlock()}
            className="editor-button"
          >
            ➕ Создать блок
          </button>
          <div style={{ position: 'relative' }}>
            <button 
              onClick={() => setQuizDropdownOpen(!quizDropdownOpen)}
              onBlur={() => setTimeout(() => setQuizDropdownOpen(false), 150)}
              className="editor-button quiz-button"
            >
              🎯 Создать квиз ▾
            </button>
            {quizDropdownOpen && (
              <div
                style={{
                  position: 'absolute',
                  top: '100%',
                  left: 0,
                  marginTop: '4px',
                  background: '#fff',
                  border: '1px solid #ddd',
                  borderRadius: '8px',
                  boxShadow: '0 4px 12px rgba(0,0,0,0.15)',
                  zIndex: 100,
                  minWidth: '180px'
                }}
              >
                <button
                  type="button"
                  className="editor-button quiz-button"
                  style={{ display: 'block', width: '100%', textAlign: 'left', borderRadius: 0 }}
                  onClick={() => { flowEditorRef.current?.createQuizBlock(); setQuizDropdownOpen(false); }}
                >
                  🎯 Создать квиз
                </button>
                <button
                  type="button"
                  className="editor-button"
                  style={{ display: 'block', width: '100%', textAlign: 'left', borderRadius: 0 }}
                  onClick={() => { flowEditorRef.current?.createTriviaBlock(); setQuizDropdownOpen(false); }}
                >
                  🎲 Создать Викторину
                </button>
              </div>
            )}
          </div>
          <div style={{ position: 'relative' }}>
            <button 
              onClick={() => setStatsDropdownOpen(!statsDropdownOpen)}
              onBlur={() => setTimeout(() => setStatsDropdownOpen(false), 150)}
              className="editor-button stats-button"
            >
              📊 Статистика квизов ▾
            </button>
            {statsDropdownOpen && (
              <div
                style={{
                  position: 'absolute',
                  top: '100%',
                  left: 0,
                  marginTop: '4px',
                  background: '#fff',
                  border: '1px solid #ddd',
                  borderRadius: '8px',
                  boxShadow: '0 4px 12px rgba(0,0,0,0.15)',
                  zIndex: 100,
                  minWidth: '200px'
                }}
              >
                <button
                  type="button"
                  className="editor-button stats-button"
                  style={{ display: 'block', width: '100%', textAlign: 'left', borderRadius: 0 }}
                  onClick={() => { setShowStats(true); setStatsDropdownOpen(false); }}
                >
                  📊 Статистика квизов
                </button>
                <button
                  type="button"
                  className="editor-button"
                  style={{ display: 'block', width: '100%', textAlign: 'left', borderRadius: 0 }}
                  onClick={() => { setShowTriviaStats(true); setStatsDropdownOpen(false); }}
                >
                  🎲 Статистика викторин
                </button>
              </div>
            )}
          </div>
          <button 
            onClick={() => setShowLoyalty(true)}
            className="editor-button loyalty-button"
          >
            🎁 Программа лояльности
          </button>
          <button 
            onClick={() => setShowSourceStats(true)}
            className="editor-button source-stats-button"
          >
            📈 Статистика по источникам
          </button>
          <button 
            onClick={() => setShowGiveaways(true)}
            className="editor-button giveaways-button"
          >
            🎲 Розыгрыши
          </button>
          <div className="bot-status">
            Статус бота: {botStatus?.isRunning ? '🟢 Запущен' :
              botStatus?.isActive ? '🟡 Ожидает запуска' : botStatus ? '🔴 Остановлен' : '…'}
          </div>
          {botStatus && (
            <button type="button" onClick={() => handleSaveBot(false)} disabled={isLoading} className="editor-button">
              {botStatus.isActive ? 'Сохранить и применить' : 'Сохранить'}
            </button>
          )}
          {botStatus && !botStatus.isActive && (
            <button 
              onClick={() => handleSaveBot(true)}
              disabled={isLoading}
              className="editor-button start-button"
            >
              {isLoading ? '⏳ Подключение...' : '🚀 Запустить'}
            </button>
          )}
          {botStatus?.isActive && (
            <button 
              onClick={handleStopBot}
              disabled={isLoading}
              className="editor-button stop-button"
            >
              {isLoading ? '⏳ Остановка...' : '🛑 Остановить'}
            </button>
          )}
        </div>

        <div role="status">{notice}</div>
        {error && (
          <div className="error-message" role="alert">
            ❌ {error}
          </div>
        )}

        <FlowEditor ref={flowEditorRef} botId={selectedBotId} />
        
        {showStats && (
          <QuizStats 
            blocks={flowEditorRef.current?.getState()?.blocks || []}
            botId={selectedBotId}
            onClose={() => setShowStats(false)}
          />
        )}
        
        {showTriviaStats && (
          <TriviaStats
            blocks={flowEditorRef.current?.getState()?.blocks || []}
            botId={selectedBotId}
            onClose={() => setShowTriviaStats(false)}
          />
        )}
        
        {showLoyalty && (
          <LoyaltyProgram 
            botId={selectedBotId}
            onClose={() => setShowLoyalty(false)}
          />
        )}
        
        {showSourceStats && (
          <div className="modal-overlay" onClick={() => setShowSourceStats(false)}>
            <div className="modal-content" onClick={(e) => e.stopPropagation()}>
              <div className="modal-header">
                <h2>Статистика по источникам</h2>
                <button className="close-button" onClick={() => setShowSourceStats(false)}>×</button>
              </div>
              <SourceStatistics botId={selectedBotId} />
            </div>
          </div>
        )}
        
        {showGiveaways && (
          <Giveaways 
            botId={selectedBotId}
            onClose={() => setShowGiveaways(false)}
          />
        )}
      </div>
    );
  }

  // Иначе показываем список ботов
  return <BotsList onSelectBot={handleSelectBot} />;
}

export default App;
