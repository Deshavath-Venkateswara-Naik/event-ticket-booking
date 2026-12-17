/** A message box. tone: info, error or empty. */
export default function Notice({ tone = 'info', title, children, onDismiss }) {
  return (
    <div className={`notice notice-${tone}`} role={tone === 'error' ? 'alert' : 'status'}>
      {title && <strong>{title}</strong>}
      {children}
      {onDismiss && (
        <button type="button" className="notice-dismiss" onClick={onDismiss} aria-label="Dismiss message">×</button>
      )}
    </div>
  );
}
