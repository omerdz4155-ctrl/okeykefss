import React from 'react';
import { BookOpen, X } from 'lucide-react';
import { OKEY_COLOR_RULES, TILE_COLORS } from '../engine/tiles';

interface RulesModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const RulesModal: React.FC<RulesModalProps> = ({ isOpen, onClose }) => {
  if (!isOpen) return null;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: 14,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
            <BookOpen size={20} color="#fde68a" />
            <h2
              style={{
                margin: 0,
                fontFamily: 'var(--font-display)',
                fontSize: 20,
                fontWeight: 900,
              }}
            >
              17 Açar (Göbek 17) Okey Kuralları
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

        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
            fontSize: 13.5,
            lineHeight: 1.55,
            color: 'rgba(226, 232, 240, 0.9)',
          }}
        >
          <div
            style={{
              padding: 12,
              borderRadius: 14,
              background: 'rgba(255,255,255,0.05)',
              border: '1px solid rgba(255,255,255,0.09)',
            }}
          >
            <strong style={{ color: '#6ee7b7' }}>1. 17 Açma ve Artırmalı Baraj (17 → 17.1 → 17.2 → 18)</strong>
            <p style={{ margin: '5px 0 0' }}>
              İlk açılışta oluşturduğunuz geçerli <strong>seriler</strong> (aynı renk ardışık
              1&apos;den 13&apos;e, açılışta tek per en fazla <strong>5 taş</strong> — 6 taş
              olduğunda <code>1-2-3</code> ve <code>4-5-6</code> olarak iki ayrı per açılır;{' '}
              <em>13&apos;ten sonra 1 konulamaz</em>) ve <strong>düz perlerin</strong> değerleri
              ortadaki taş + ekstra taşların 3&apos;e bölümüyle hesaplanır (örn.{' '}
              <code>1-2-3-4-5</code> → 2 + (4+5)/3 = <strong>5</strong>,{' '}
              <code>3-4-5-6</code> → 5 + 3/3 = <strong>6</strong>,{' '}
              <code>12-12-12</code> → <strong>12</strong>). Biri <strong>17</strong> ile
              açtığında bir sonraki oyuncunun en az bir üstünü (<strong>17.1</strong>) açması
              gerekir (<code>17 → 17.1 → 17.2 → 18</code>).
            </p>
          </div>

          <div
            style={{
              padding: 12,
              borderRadius: 14,
              background: 'rgba(255,255,255,0.05)',
              border: '1px solid rgba(255,255,255,0.09)',
            }}
          >
            <strong style={{ color: '#d8b4fe' }}>2. Çift Açma (2 ile Çarpıp 3&apos;e Böl) &amp; 2× Biter</strong>
            <p style={{ margin: '5px 0 0' }}>
              Seri/per yerine en az <strong>4 çift</strong> ve çiftlerin değerlerinin{' '}
              <code>(toplam × 2) ÷ 3</code> hesabı mevcut barajı geçiyorsa çift açabilirsiniz (örn.
              4 adet 13 çifti → <code>104 ÷ 3 = 34.2</code>). <em>Önemli:</em> Çift açan oyuncu o el
              boyunca seri/per açamaz ve yerdeki serilere taş işleyemez.{' '}
              <strong>Çift açıp biten</strong> veya <strong>Okeyle biten</strong> oyuncu{' '}
              <strong>2 kat Biter</strong> kazanır (örn. Mavi Okey normalde 6 Biter iken çift veya
              Okeyle bitince <strong>12 Biter = −1200</strong> kazanır!).
            </p>
          </div>

          <div
            style={{
              padding: 12,
              borderRadius: 14,
              background: 'rgba(255,255,255,0.05)',
              border: '1px solid rgba(255,255,255,0.09)',
            }}
          >
            <strong style={{ color: '#fde68a' }}>
              3. Okey Rengine Göre Özel Ceza &amp; Çarpan Sistemi
            </strong>
            <p style={{ margin: '5px 0 8px' }}>
              El bittiğinde rakiplerin cezası o elin <strong>Okey taşının rengine</strong> göre
              otomatik hesaplanır. <strong>Hiç kimse açmadan biri biterse</strong> rakiplerin hiç
              açmama cezası <strong>1.5 katı</strong> yazılır (Mavi 900, Kırmızı 750, Siyah 600,
              Sarı 450):
            </p>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                gap: 8,
              }}
            >
              {TILE_COLORS.map((c) => {
                const r = OKEY_COLOR_RULES[c];
                return (
                  <div
                    key={c}
                    style={{
                      padding: '8px 10px',
                      borderRadius: 11,
                      background: 'rgba(0,0,0,0.28)',
                      border: `1px solid ${r.accentHex}`,
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      fontSize: 12.5,
                    }}
                  >
                    <strong>{r.label} Okey</strong>
                    <span style={{ color: '#fde68a', fontWeight: 700 }}>
                      {r.multiplier}x • Açmama {r.noOpenPenalty}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          <div
            style={{
              padding: 12,
              borderRadius: 14,
              background: 'rgba(255,255,255,0.05)',
              border: '1px solid rgba(255,255,255,0.09)',
            }}
          >
            <strong style={{ color: '#7dd3fc' }}>
              4. 7 El Tur, Biter Düşümü, İşleme Cezası &amp; Yerden Okey Alma
            </strong>
            <p style={{ margin: '5px 0 0' }}>
              • <strong>7 El = 1 Tur &amp; Biterler:</strong> Eli bitiren oyuncu Okey rengine göre{' '}
              <strong>Biter</strong> kazanır (Mavi <strong>6</strong>, Kırmızı <strong>5</strong>,
              Siyah <strong>4</strong>, Sarı <strong>3</strong>). 7 el sonunda her Biter{' '}
              <code>−100</code> olarak cezalardan düşülür (örn. 700 ceza ve 6 Biter →{' '}
              <strong>100 Net Skor</strong>).<br />
              • <strong>İşleme &amp; Yandan Taş Verme Cezası (×10):</strong> Rakibin açtığı pere
              işlediğiniz her taş için veya rakibin size attığı taşı yandan alıp kullandığınızda
              rakibe <strong>taş değeri × 10</strong> ceza yazılır (örn. Mavi 13 işleme →{' '}
              <strong>+130</strong>, Mavi 10 yandan alma → <strong>+100</strong>).<br />
              • <strong>Seride Maks. 2 Taş Kuralı:</strong> Aynı turda rakibin serisine en fazla{' '}
              <strong>2 taş</strong> işlenebilir (3. taş işlenemez, kendi başına perdir).<br />
              • <strong>Yerden Okey Alma:</strong> Serideki Okey&apos;i almak için tek eksik taş
              yeterlidir (örn. Mavi 1-OKEY-3 → Mavi 2). 3&apos;lü düz perdeki Okey&apos;i almak
              için ise eksik olan <strong>her iki rengi aynı anda</strong> işlemeniz gerekir (örn.
              K13-S13-OKEY → Sarı 13 + Mavi 13).
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
