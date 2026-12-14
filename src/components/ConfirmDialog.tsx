import React, { useRef } from 'react';
import { useModal } from './useModal';

export interface ConfirmRequest {
  title: string;
  message: string;
  confirm: string;
  onConfirm: () => void;
}

export function ConfirmDialog({ request, onClose }: { request: ConfirmRequest; onClose: () => void }): React.ReactElement {
  const button = useRef<HTMLButtonElement>(null);
  const card = useRef<HTMLDivElement>(null);
  useModal(card, button, onClose);
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div ref={card} className="modal-card confirm" role="alertdialog" aria-modal="true" aria-label={request.title} onClick={(e) => e.stopPropagation()}>
        <h3>{request.title}</h3>
        <p>{request.message}</p>
        <div className="modal-actions">
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            ref={button}
            className="btn btn-primary"
            onClick={() => {
              onClose();
              request.onConfirm();
            }}
          >
            {request.confirm}
          </button>
        </div>
      </div>
    </div>
  );
}
