import type { Config } from "tailwindcss";

/**
 * QueryPilot design tokens — "The Checkpoint" concept.
 *
 * QueryPilot sits at a checkpoint between plain language and a database:
 * a request comes in, gets translated, gets inspected, and only a
 * validated, read-only query is ever allowed through. The palette and
 * the signature "seal" component (see components/Seal.tsx) both come
 * from that idea directly, rather than a generic dashboard look.
 *
 *  - ink      deep blue-charcoal, the dark-mode surface
 *  - paper    cool sage-grey paper, the light-mode surface (deliberately
 *             not the near-ubiquitous warm cream #F4F1EA)
 *  - seal     verdigris green — "validated / safe to run", used for the
 *             signature seal mark and success states
 *  - ochre    warm amber — caution, assumptions, warnings
 *  - slate    muted ledger-blue — links, secondary actions, structure
 *  - brick    muted brick red — rejected/unsafe, used sparingly
 */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}", "../../packages/ui/src/**/*.{ts,tsx}"],
  darkMode: "class",
  theme: {
    extend: {
      colors: {
        ink: {
          DEFAULT: "#12161c",
          soft: "#1a2029",
          softer: "#232b36",
          line: "#2e3946"
        },
        paper: {
          DEFAULT: "#edefea",
          soft: "#f5f6f2",
          softer: "#ffffff",
          line: "#d9dcd3"
        },
        seal: {
          DEFAULT: "#2f6f5e",
          soft: "#e4efe9",
          dark: "#1f4d40"
        },
        ochre: {
          DEFAULT: "#b8843a",
          soft: "#f5ebd9",
          dark: "#8a611f"
        },
        slate: {
          DEFAULT: "#3d5a80",
          soft: "#e3e9f1",
          dark: "#293f5c"
        },
        brick: {
          DEFAULT: "#a6432f",
          soft: "#f6e2dc",
          dark: "#7a2f20"
        }
      },
      fontFamily: {
        display: ["Fraunces", "ui-serif", "Georgia", "serif"],
        sans: [
          "Inter",
          "Noto Sans Devanagari",
          "Noto Sans",
          "ui-sans-serif",
          "system-ui",
          "sans-serif"
        ],
        mono: ['"IBM Plex Mono"', "ui-monospace", "SFMono-Regular", "monospace"]
      },
      boxShadow: {
        seal: "0 1px 2px rgba(18,22,28,0.06), 0 8px 24px -12px rgba(18,22,28,0.18)",
        panel: "0 1px 0 rgba(18,22,28,0.04), 0 12px 32px -18px rgba(18,22,28,0.22)"
      },
      backgroundImage: {
        grain: "radial-gradient(circle at 1px 1px, rgba(18,22,28,0.06) 1px, transparent 0)"
      },
      keyframes: {
        stamp: {
          "0%": { transform: "scale(2.2) rotate(-14deg)", opacity: "0" },
          "55%": { transform: "scale(0.94) rotate(-6deg)", opacity: "1" },
          "75%": { transform: "scale(1.04) rotate(-8deg)" },
          "100%": { transform: "scale(1) rotate(-6deg)", opacity: "1" }
        },
        "fade-up": {
          "0%": { transform: "translateY(8px)", opacity: "0" },
          "100%": { transform: "translateY(0)", opacity: "1" }
        }
      },
      animation: {
        stamp: "stamp 0.6s cubic-bezier(.2,1.4,.4,1) both",
        "fade-up": "fade-up 0.5s ease-out both"
      }
    }
  },
  plugins: []
} satisfies Config;
