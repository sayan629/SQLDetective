import {
  ArrowRight,
  BookOpen,
  Database,
  FileSearch,
  SearchCheck,
  Terminal,
} from "lucide-react";
import { ActionLink } from "@/components/ui/action-link";
import { Reveal } from "@/components/shared/reveal";
import { HeroArtwork } from "@/components/shared/hero-artwork";
import { HeroCopy } from "@/components/shared/hero-copy";
import { ProcessCard } from "@/components/shared/process-card";

const steps = [
  {
    icon: FileSearch,
    title: "Review the case",
    text: "Read the briefing and get familiar with the people, places, and evidence.",
  },
  {
    icon: Database,
    title: "Query the evidence",
    text: "Use SQL to search records, connect tables, and uncover hidden patterns.",
  },
  {
    icon: SearchCheck,
    title: "Connect the clues",
    text: "Build your theory from the records and identify the culprit.",
  },
];

export default function HomePage() {
  return (
    <main id="main">
      <section className="hero container" aria-labelledby="hero-title">
        <Reveal entrance>
          <div className="hero-grid">
            <HeroCopy>
              <div className="eyebrow">
                <span className="status-dot" /> Investigation platform
              </div>
              <h1 id="hero-title">
                Every query
                <br />
                reveals a <span>clue.</span>
              </h1>
              <p className="hero-description">
                Step into the role of a detective. Interrogate the data, follow
                the evidence, and solve mysteries with SQL.
              </p>
              <div className="hero-actions">
                <ActionLink href="/briefing">
                  Start Investigating{" "}
                  <ArrowRight size={18} aria-hidden="true" />
                </ActionLink>
                <ActionLink href="/#how-it-works" variant="outline">
                  <BookOpen size={18} aria-hidden="true" /> How It Works
                </ActionLink>
              </div>
              <div className="hero-caption">
                <Terminal size={15} aria-hidden="true" /> SQL-powered mystery
                game
              </div>
            </HeroCopy>
            <HeroArtwork>
              {/* The illustration is decorative and contains no case data. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/images/evidence-board.svg"
                alt="Illustrated investigation board with a photograph, notes, and evidence markers"
                width="660"
                height="500"
              />
            </HeroArtwork>
          </div>
        </Reveal>
      </section>
      <section
        id="how-it-works"
        className="how-section"
        aria-labelledby="how-title"
      >
        <div className="container">
          <Reveal>
            <div className="section-heading">
              <div className="section-kicker">
                <span /> The process
              </div>
              <h2 id="how-title">How it works</h2>
              <p>From first lead to final theory, the data is your witness.</p>
            </div>
            <div className="steps-grid">
              {steps.map(({ icon: Icon, title, text }, index) => (
                <ProcessCard index={index} key={title}>
                  <div className="step-top">
                    <span className="step-icon">
                      <Icon size={22} strokeWidth={1.7} aria-hidden="true" />
                    </span>
                    <span className="step-number">0{index + 1}</span>
                  </div>
                  <h3>{title}</h3>
                  <p>{text}</p>
                </ProcessCard>
              ))}
            </div>
          </Reveal>
        </div>
      </section>
      <section className="closing-section" aria-labelledby="closing-title">
        <div className="container closing-inner">
          <Reveal>
            <div className="section-kicker">
              <span /> Your next lead
            </div>
            <h2 id="closing-title">The evidence is waiting.</h2>
            <p>
              Get ready to turn questions into queries and clues into a
              conclusion.
            </p>
            <div className="hero-actions">
              <ActionLink href="/sign-up">
                Create an account <ArrowRight size={18} aria-hidden="true" />
              </ActionLink>
              <ActionLink href="/briefing" variant="outline">
                Read the briefing
              </ActionLink>
            </div>
            <p className="closing-note">
              Your investigation starts here. Sign in, explore the cases, and uncover
              the truth one query at a time.
            </p>
          </Reveal>
        </div>
      </section>
    </main>
  );
}
