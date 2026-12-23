import React, { useState } from 'react';
import { Delete, Lock } from 'lucide-react';
import { hashPin } from '../lib/storage.ts';

interface PinLockScreenProps {
  expectedHash: string;
  onUnlock: () => void;
}

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'del'];

export const PinLockScreen: React.FC<PinLockScreenProps> = ({
  expectedHash,
  onUnlock,
}) => {
  const [digits, setDigits] = useState('');
  const [error, setError] = useState(false);

  const handleDigit = async (digit: string) => {
    if (digits.length >= 4) return;
    setError(false);
    const next = digits + digit;
    setDigits(next);

    if (next.length === 4) {
      const candidate = await hashPin(next);
      if (candidate === expectedHash) {
        onUnlock();
      } else {
        setError(true);
        setTimeout(() => {
          setDigits('');
          setError(false);
        }, 550);
      }
    }
  };

  const handleDelete = () => {
    setError(false);
    setDigits((prev) => prev.slice(0, -1));
  };

  return (
    <div className="pin-screen" role="dialog" aria-label="SiriGem PIN Lock">
      <div className="pin-card">
        <div className="pin-icon-wrap">
          <Lock size={24} />
        </div>
        <h1 className="pin-title">SiriGem Locked</h1>
        <p className="pin-subtitle">Enter your 4-digit local PIN</p>

        <div className={`pin-dots ${error ? 'pin-shake' : ''}`} aria-live="polite">
          {[0, 1, 2, 3].map((idx) => (
            <span
              key={idx}
              className={`pin-dot ${idx < digits.length ? 'filled' : ''} ${error ? 'error' : ''}`}
            />
          ))}
        </div>

        <div className="pin-keypad">
          {KEYS.map((key, idx) => {
            if (key === '') {
              return <div key={`empty-${idx}`} className="pin-key-spacer" />;
            }
            if (key === 'del') {
              return (
                <button
                  key="del"
                  type="button"
                  className="pin-key pin-key-ghost"
                  onClick={handleDelete}
                  aria-label="Delete digit"
                >
                  <Delete size={22} />
                </button>
              );
            }
            return (
              <button
                key={key}
                type="button"
                className="pin-key"
                onClick={() => void handleDigit(key)}
              >
                {key}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
