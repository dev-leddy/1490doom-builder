import BottomSheet from './BottomSheet'
import { useTrackerStore } from '../store/trackerStore'
import { useBuilderStore } from '../store/builderStore'

function formatAge(ms) {
  const minutes = Math.floor(ms / 60000)
  const hours = Math.floor(ms / 3600000)
  const days = Math.floor(ms / 86400000)
  if (days > 0) return `${days} day${days > 1 ? 's' : ''} ago`
  if (hours > 0) return `${hours} hour${hours > 1 ? 's' : ''} ago`
  if (minutes > 0) return `${minutes} min${minutes > 1 ? 's' : ''} ago`
  return 'just now'
}

export default function RestorePromptModal() {
  const { setShowRestorePrompt, restoreSession, openTracker, pendingRestore } = useTrackerStore()
  const builderState = useBuilderStore(s => s)
  const ageStr = pendingRestore?.savedAt ? formatAge(Date.now() - pendingRestore.savedAt) : null

  const handleRestore = () => {
    const stored = pendingRestore?.data
    setShowRestorePrompt(false)
    restoreSession(stored)
  }

  const handleNewGame = () => {
    setShowRestorePrompt(false)
    openTracker(builderState) // overwrites the saved game
  }

  return (
    <BottomSheet
      title="RESUME GAME?"
      onClose={() => setShowRestorePrompt(false)} // closing is not an answer: the saved game stays
      footer={
        <div style={{ display: 'flex', gap: '0.5rem', width: '100%' }}>
          <button
            onClick={handleRestore}
            style={{
              flex: 1,
              padding: '0.75rem',
              background: '#2d7a3e',
              border: '1px solid #1a5c2a',
              color: '#fff',
              fontFamily: "'Oswald', sans-serif",
              fontSize: '1.1rem',
              fontWeight: 600,
              letterSpacing: '0.1em',
              textTransform: 'uppercase',
              cursor: 'pointer',
              transition: 'background 0.2s',
            }}
          >
            RESTORE GAME
          </button>
          <button
            onClick={handleNewGame}
            style={{
              flex: 1,
              padding: '0.75rem',
              background: '#be4127',
              border: '1px solid #8a2a1a',
              color: '#fff',
              fontFamily: "'Oswald', sans-serif",
              fontSize: '1.1rem',
              fontWeight: 600,
              letterSpacing: '0.1em',
              textTransform: 'uppercase',
              cursor: 'pointer',
              transition: 'background 0.2s',
            }}
          >
            NEW GAME
          </button>
        </div>
      }
      >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
        {ageStr && (
          <div style={{ fontSize: '0.8rem', color: 'rgba(255,255,255,0.5)' }}>
            Last played {ageStr}
          </div>
        )}
        <p style={{ color: '#fff', margin: 0 }}>
          Restore previous game or start fresh?
        </p>
      </div>
    </BottomSheet>
  )
}
