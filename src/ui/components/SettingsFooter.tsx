/** The Save and Reset buttons at the bottom of a settings page. */
export function SettingsFooter({ onSave, onReset, saving }: { readonly onSave: () => void; readonly onReset: () => void; readonly saving?: boolean }) {
  return (
    <footer className="settings-footer">
      <button type="button" className="btn btn-primary" disabled={saving === true} onClick={onSave}>
        Save changes
      </button>
      <button type="button" className="btn" onClick={onReset}>
        Reset to defaults
      </button>
    </footer>
  );
}
