import Modal from './Modal'

export default function Confirm({ open, title, message, confirmLabel = 'تأكيد', cancelLabel = 'إلغاء', danger, busy, onConfirm, onCancel }) {
  return (
    <Modal
      open={open}
      onClose={onCancel}
      title={title || 'تأكيد'}
      width="sm"
      footer={
        <div className="flex gap-2">
          <button className="btn btn-ghost flex-1" onClick={onCancel} disabled={busy}>{cancelLabel}</button>
          <button className={`btn flex-1 ${danger ? 'btn-danger' : 'btn-primary'}`} onClick={onConfirm} disabled={busy}>
            {busy ? 'جارٍ…' : confirmLabel}
          </button>
        </div>
      }
    >
      <p className="text-sm text-primary/70 leading-relaxed">{message}</p>
    </Modal>
  )
}
