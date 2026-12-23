import React from 'react';
import { Check, Palette, Sliders, X } from 'lucide-react';
import { GameSettings } from '../engine/types';
import {
  RACK_STYLES,
  RackStyleId,
  TABLE_THEMES,
  TableThemeId,
} from '../themes/presets';

interface CustomizationDrawerProps {
  isOpen: boolean;
  tableThemeId: TableThemeId;
  rackStyleId: RackStyleId;
  settings: GameSettings;
  onSelectTableTheme: (id: TableThemeId) => void;
  onSelectRackStyle: (id: RackStyleId) => void;
  onUpdateSettings: (partial: Partial<GameSettings>) => void;
  onClose: () => void;
}

export const CustomizationDrawer: React.FC<CustomizationDrawerProps> = ({
  isOpen,
  tableThemeId,
  rackStyleId,
  settings,
  onSelectTableTheme,
  onSelectRackStyle,
  onUpdateSettings,
  onClose,
}) => {
  if (!isOpen) return null;

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside className="drawer-card" onClick={(e) => e.stopPropagation()}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: 18,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
            <Palette size={19} color="#34d399" />
            <h2
              style={{
                margin: 0,
                fontFamily: 'var(--font-display)',
                fontSize: 18,
                fontWeight: 800,
              }}
            >
              Tema & Istaka Tasarımı
            </h2>
          </div>
          <button
            className="hud-btn"
            style={{ width: 32, height: 32, padding: 0 }}
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </div>

        {/* Rack Style Selector */}
        <section style={{ marginBottom: 22 }}>
          <h3
            style={{
              margin: '0 0 10px',
              fontSize: 12,
              textTransform: 'uppercase',
              letterSpacing: '0.07em',
              color: 'rgba(148, 163, 184, 0.9)',
            }}
          >
            Istaka Modelleri (Tek Tıkla Değiştir)
          </h3>
          <div className="preset-grid">
            {RACK_STYLES.map((rack) => {
              const selected = rack.id === rackStyleId;
              return (
                <button
                  key={rack.id}
                  className={`preset-option ${selected ? 'selected' : ''}`}
                  onClick={() => onSelectRackStyle(rack.id)}
                >
                  <div
                    className="preset-swatch"
                    style={{ background: rack.swatch }}
                  />
                  <div style={{ flex: 1 }}>
                    <div
                      style={{
                        fontFamily: 'var(--font-display)',
                        fontWeight: 700,
                        fontSize: 13.5,
                      }}
                    >
                      {rack.name}
                    </div>
                    <div style={{ fontSize: 11.5, opacity: 0.7 }}>
                      {rack.subtitle}
                    </div>
                  </div>
                  {selected && <Check size={17} color="#34d399" />}
                </button>
              );
            })}
          </div>
        </section>

        {/* Table Theme Selector */}
        <section style={{ marginBottom: 22 }}>
          <h3
            style={{
              margin: '0 0 10px',
              fontSize: 12,
              textTransform: 'uppercase',
              letterSpacing: '0.07em',
              color: 'rgba(148, 163, 184, 0.9)',
            }}
          >
            Masa & Atmosfer Temaları
          </h3>
          <div className="preset-grid">
            {TABLE_THEMES.map((theme) => {
              const selected = theme.id === tableThemeId;
              return (
                <button
                  key={theme.id}
                  className={`preset-option ${selected ? 'selected' : ''}`}
                  onClick={() => onSelectTableTheme(theme.id)}
                >
                  <div
                    className="preset-swatch"
                    style={{ background: theme.swatch }}
                  />
                  <div style={{ flex: 1 }}>
                    <div
                      style={{
                        fontFamily: 'var(--font-display)',
                        fontWeight: 700,
                        fontSize: 13.5,
                      }}
                    >
                      {theme.name}
                    </div>
                    <div style={{ fontSize: 11.5, opacity: 0.7 }}>
                      {theme.subtitle}
                    </div>
                  </div>
                  {selected && <Check size={17} color="#34d399" />}
                </button>
              );
            })}
          </div>
        </section>

        {/* Game Rule Settings */}
        <section>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              marginBottom: 10,
              fontSize: 12,
              textTransform: 'uppercase',
              letterSpacing: '0.07em',
              color: 'rgba(148, 163, 184, 0.9)',
              fontWeight: 700,
            }}
          >
            <Sliders size={13} />
            <span>Oyun Ayarları</span>
          </div>

          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
              padding: 12,
              borderRadius: 14,
              background: 'rgba(255,255,255,0.04)',
              border: '1px solid rgba(255,255,255,0.1)',
            }}
          >
            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                fontSize: 13,
                cursor: 'pointer',
              }}
            >
              <div>
                <div style={{ fontWeight: 700 }}>Artırmalı Mod</div>
                <div style={{ fontSize: 11, opacity: 0.68 }}>
                  İlk açandan sonra baraj +1 yükselir
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.progressiveMode}
                onChange={(e) =>
                  onUpdateSettings({ progressiveMode: e.target.checked })
                }
                style={{ width: 18, height: 18, accentColor: '#10b981' }}
              />
            </label>

            <div>
              <div
                style={{
                  fontSize: 13,
                  fontWeight: 700,
                  marginBottom: 6,
                }}
              >
                Bot Oynama Hızı
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                {[
                  { label: 'Hızlı', ms: 420 },
                  { label: 'Normal', ms: 750 },
                  { label: 'Rahat', ms: 1150 },
                ].map((opt) => (
                  <button
                    key={opt.label}
                    className={`hud-btn ${settings.botSpeedMs === opt.ms ? 'active' : ''}`}
                    style={{ flex: 1, height: 32, fontSize: 12 }}
                    onClick={() => onUpdateSettings({ botSpeedMs: opt.ms })}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>
      </aside>
    </div>
  );
};
