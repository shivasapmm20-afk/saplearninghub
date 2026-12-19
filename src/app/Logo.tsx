// The app logo (our own blue parrot drawing), used for the side panel,
// Settings > About and the Mac menu bar. Same artwork as the app icon.
const LOGO = new URL("../assets/logo.svg", import.meta.url).href;

export function Logo({ size = 34, className = "" }: { size?: number; className?: string }) {
  return <img className={`app-logo ${className}`} src={LOGO} width={size} height={size} alt="" draggable={false} />;
}
