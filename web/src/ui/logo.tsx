/** The project's mark (public/logo.svg). */
export function Logo({ size = 24 }: { size?: number }) {
  return <img src="./logo.svg" width={size} height={size} alt="" className="logo" />;
}
