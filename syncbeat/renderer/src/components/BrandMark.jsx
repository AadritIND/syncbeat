import logoMark from '../../../assets/logo-mark.svg';

export default function BrandMark({ className = '', alt = '' }) {
  return (
    <img
      src={logoMark}
      alt={alt}
      className={`brand-mark ${className}`.trim()}
      draggable="false"
      decoding="async"
    />
  );
}
