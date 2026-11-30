/**
 * The AviatorX logo, fixed to the top-left of the screen.
 * The artwork is web/public/logo.svg (swap that file to change it), and the
 * browser tab icon is web/app/icon.svg. Size and position: .logo-badge in app/globals.css.
 */
export default function Logo() {
  return (
    <div className="logo-badge">
      <img src="/logo.svg" alt="AviatorX logo" />
    </div>
  );
}
