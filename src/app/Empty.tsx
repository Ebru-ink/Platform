/**
 * A room with nothing in it yet (a real project on its first day): what will appear here, and the way to make it
 * appear. Drawn in the room's own colours (--room, --on-room), with the room's drop as its mark.
 */
export function Empty({ title, line, act, onAct, color }: { title: string; line: string; act?: string; onAct?: () => void; color?: string }) {
  return (
    <div className="empty" style={color ? ({ '--c': color } as React.CSSProperties) : undefined}>
      <i className="empty-drop" aria-hidden="true" />
      <h3>{title}</h3>
      <p>{line}</p>
      {act && onAct && (
        <button type="button" className="empty-act" onClick={onAct}>
          {act}
        </button>
      )}
    </div>
  );
}
