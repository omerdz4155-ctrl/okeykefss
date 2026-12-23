import React, { useEffect, useRef, useState } from 'react';
import { Send, Sparkles, X } from 'lucide-react';
import { ChatMessage } from '../engine/types';

interface ChatPanelProps {
  isOpen: boolean;
  messages: ChatMessage[];
  onClose: () => void;
  onSendMessage: (text: string) => void;
}

const QUICK_PHRASES = [
  'İyi oyunlar 👋',
  'Hızlı ol ⚡',
  'Eyvah! 😱',
  'Tebrikler 👏',
  '🔥',
  '😂',
  '🍀',
];

export const ChatPanel: React.FC<ChatPanelProps> = ({
  isOpen,
  messages,
  onClose,
  onSendMessage,
}) => {
  const [draft, setDraft] = useState('');
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (isOpen) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, isOpen]);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed) return;
    onSendMessage(trimmed);
    setDraft('');
  };

  return (
    <aside className="chat-panel" aria-label="Masa Sohbeti">
      <div className="chat-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Sparkles size={15} color="#38bdf8" />
          <span
            style={{
              fontFamily: 'var(--font-display)',
              fontWeight: 800,
              fontSize: 13.5,
            }}
          >
            Masa Sohbeti
          </span>
          <span className="pill-tag" style={{ fontSize: 10, color: '#6ee7b7' }}>
            4 Online
          </span>
        </div>
        <button
          onClick={onClose}
          style={{
            background: 'rgba(255,255,255,0.08)',
            border: 'none',
            color: '#cbd5e1',
            borderRadius: 8,
            width: 26,
            height: 26,
            display: 'grid',
            placeItems: 'center',
            cursor: 'pointer',
          }}
          title="Sohbeti Gizle"
        >
          <X size={14} />
        </button>
      </div>

      <div className="chat-messages">
        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`chat-msg ${
              msg.isSystem
                ? 'system'
                : msg.senderId === 'p-south'
                ? 'self'
                : ''
            }`}
          >
            {!msg.isSystem && (
              <div
                style={{
                  fontSize: 10.5,
                  color: 'rgba(203, 213, 225, 0.72)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 4,
                  marginBottom: 2,
                }}
              >
                <span>{msg.senderAvatar}</span>
                <strong>{msg.senderName}</strong>
                <span style={{ opacity: 0.6 }}>{msg.timestamp}</span>
              </div>
            )}
            <div className="chat-msg-bubble">{msg.text}</div>
          </div>
        ))}
        <div ref={bottomRef} />
      </div>

      <div className="chat-quick-bar">
        {QUICK_PHRASES.map((phrase) => (
          <button
            key={phrase}
            type="button"
            className="quick-chip"
            onClick={() => onSendMessage(phrase)}
          >
            {phrase}
          </button>
        ))}
      </div>

      <form className="chat-input-row" onSubmit={handleSubmit}>
        <input
          className="chat-input"
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Mesaj yaz..."
          maxLength={120}
        />
        <button
          type="submit"
          className="hud-btn"
          style={{
            background: 'linear-gradient(135deg, #0284c7, #38bdf8)',
            border: 'none',
            padding: '0 12px',
          }}
          title="Gönder"
        >
          <Send size={14} />
        </button>
      </form>
    </aside>
  );
};
