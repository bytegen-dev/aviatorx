import { FaGithub, FaXTwitter } from "react-icons/fa6";
import { GITHUB_URL, X_URL } from "@/lib/config";

/**
 * Two icon-only links (the project's GitHub and X) in a small rounded holder
 * fixed to the bottom-right corner. URLs live in lib/config.ts.
 */
export default function SocialLinks() {
  return (
    <nav className="social" aria-label="Project links">
      <a href={GITHUB_URL} target="_blank" rel="noopener noreferrer" aria-label="AviatorX on GitHub" title="GitHub">
        <FaGithub size={18} aria-hidden />
      </a>
      {X_URL && (
        <a href={X_URL} target="_blank" rel="noopener noreferrer" aria-label="Follow on X" title="X">
          <FaXTwitter size={17} aria-hidden />
        </a>
      )}
    </nav>
  );
}
