import { forwardRef } from 'react';
import { Music } from 'lucide-react';
import { avatarColor, cleanAvatar, initials } from '../lib/util.js';

export function Tooltip({ label, side = 'top', children, className = '' }) {
  if (!label) return children;
  return (
    <span className={`tip tip-${side} ${className}`.trim()} data-tip={label}>
      {children}
    </span>
  );
}

export const IconButton = forwardRef(function IconButton(
  {
    icon: Icon,
    label,
    active = false,
    size = 'md',
    className = '',
    children,
    title,
    ...rest
  },
  ref
) {
  return (
    <button
      ref={ref}
      type="button"
      className={`icon-btn icon-btn-${size} ${active ? 'is-active' : ''} ${className}`.trim()}
      aria-label={label}
      title={title || label}
      {...rest}
    >
      {Icon ? <Icon size={size === 'sm' ? 15 : size === 'lg' ? 20 : 17} strokeWidth={1.9} /> : children}
    </button>
  );
});

export function UserAvatar({ name, username, avatar, size = 'md', className = '', ...rest }) {
  const src = cleanAvatar(avatar);
  const label = String(name || username || '').trim() || 'Listener';
  return (
    <span
      className={`avatar avatar-${size} ${src ? 'has-avatar' : ''} ${className}`.trim()}
      style={src ? undefined : { background: avatarColor(label) }}
      {...rest}
    >
      {src ? <img src={src} alt="" draggable="false" /> : initials(label)}
    </span>
  );
}

export function Spinner({ size = 16, className = '' }) {
  return (
    <span
      className={`spinner ${className}`.trim()}
      style={{ width: size, height: size }}
      aria-hidden="true"
    />
  );
}

export function Badge({ children, tone = 'neutral', icon: Icon, className = '' }) {
  return (
    <span className={`badge badge-${tone} ${className}`.trim()}>
      {Icon ? <Icon size={12} strokeWidth={2} /> : null}
      {children}
    </span>
  );
}

export function EmptyState({ icon: Icon = Music, title, text, children, className = '' }) {
  return (
    <div className={`empty-state ${className}`.trim()}>
      <div className="empty-state-icon">
        <Icon size={24} strokeWidth={1.6} />
      </div>
      {title ? <h3>{title}</h3> : null}
      {text ? <p>{text}</p> : null}
      {children ? <div className="empty-state-actions">{children}</div> : null}
    </div>
  );
}

const SKELETON_WIDTHS = [
  ['72%', '38%'],
  ['58%', '30%'],
  ['81%', '44%'],
  ['64%', '32%'],
  ['76%', '40%'],
  ['52%', '28%'],
];

export function SkeletonRows({ count = 6 }) {
  return (
    <div className="skeleton-list" aria-hidden="true">
      {Array.from({ length: count }).map((_, index) => {
        const [title, sub] = SKELETON_WIDTHS[index % SKELETON_WIDTHS.length];
        return (
          <div className="skeleton-row" key={index}>
            <span className="skeleton skeleton-index" />
            <span className="skeleton skeleton-cover" />
            <span className="skeleton-lines">
              <span className="skeleton skeleton-line" style={{ width: title }} />
              <span className="skeleton skeleton-line short" style={{ width: sub }} />
            </span>
          </div>
        );
      })}
    </div>
  );
}

export function SectionHead({ eyebrow, title, sub, action }) {
  return (
    <div className="section-head">
      <div className="section-head-copy">
        {eyebrow ? <span className="eyebrow">{eyebrow}</span> : null}
        <h2>{title}</h2>
        {sub ? <p className="section-sub">{sub}</p> : null}
      </div>
      {action ? <div className="section-head-action">{action}</div> : null}
    </div>
  );
}
