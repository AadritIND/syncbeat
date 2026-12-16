import { AnimatePresence, motion } from 'motion/react';
import { Check, CircleAlert } from 'lucide-react';
import { useApp } from '../lib/AppContext.jsx';

export default function ToastHost() {
  const app = useApp();
  return (
    <div className="toasts" aria-live="polite" aria-atomic="false">
      <AnimatePresence initial={false}>
        {app.toasts.map((toast) => (
          <motion.div
            key={toast.id}
            className={`toast ${toast.type === 'error' ? 'is-error' : ''}`}
            layout
            initial={{ opacity: 0, y: 10, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6, scale: 0.96 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          >
            {toast.type === 'error' ? <CircleAlert size={15} /> : <Check size={15} />}
            <span>{toast.message}</span>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
