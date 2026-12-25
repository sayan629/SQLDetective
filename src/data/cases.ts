export type CaseDifficulty =
  "Beginner" | "Intermediate" | "Advanced" | "Expert";
export type CaseCategory =
  | "Financial crime"
  | "Transit"
  | "High society"
  | "Maritime"
  | "Cold case"
  | "Conspiracy";
export type CaseStatus = "available" | "locked" | "in-progress" | "completed";
export interface CaseFile {
  id: string;
  cover?: string;
  title: string;
  description: string;
  category: CaseCategory;
  difficulty: CaseDifficulty;
  status: CaseStatus;
  estimatedMinutes: number;
  victim: { name: string; occupation: string; cause: string };
  incident: { location: string; date: string; summary: string };
  objectives: readonly string[];
  evidence: readonly { name: string; description: string; records: number }[];
}

// Fictional sample case definitions and preview statuses. No progress is persisted.
export const caseFiles: readonly CaseFile[] = [
  {
    id: "midnight-ledger",
    title: "The Midnight Ledger",
    description:
      "A forensic accountant is found dead after uncovering altered financial records.",
    category: "Financial crime",
    difficulty: "Intermediate",
    status: "available",
    estimatedMinutes: 40,
    victim: {
      name: "Mara Voss",
      occupation: "Forensic accountant",
      cause: "Homicide, blunt force trauma",
    },
    incident: {
      location: "Eastbank Records Office",
      date: "October 18, 2025",
      summary:
        "Mara Voss was discovered in a locked records room at 01:20. Her last audit exposed unexplained transfers between three shell accounts.",
    },
    objectives: [
      "Reconstruct Mara's final working hours",
      "Identify who accessed the records room",
      "Connect the altered ledger entries to a suspect",
    ],
    evidence: [
      {
        name: "Access logs",
        description: "Badge entries for the records floor",
        records: 18,
      },
      {
        name: "Ledger entries",
        description: "Transactions under review",
        records: 42,
      },
      {
        name: "Witness notes",
        description: "Statements from the overnight staff",
        records: 7,
      },
    ],
  },
  {
    id: "silent-platform",
    title: "The Silent Platform",
    description:
      "A station supervisor is killed after the last train leaves an empty carriage behind.",
    category: "Transit",
    difficulty: "Beginner",
    status: "in-progress",
    estimatedMinutes: 25,
    victim: {
      name: "Jonah Reed",
      occupation: "Station supervisor",
      cause: "Homicide, suspected poisoning",
    },
    incident: {
      location: "Northline Terminal",
      date: "September 4, 2025",
      summary:
        "Jonah Reed collapsed on platform six after the final service. A passenger manifest and the station clock disagree about who remained inside.",
    },
    objectives: [
      "Trace office access",
      "Connect the office evidence",
      "Follow the signal trail",
    ],
    evidence: [
      {
        name: "Access logs",
        description: "Recorded station movements",
        records: 5,
      },
      {
        name: "Evidence register",
        description: "Exhibits collected around the terminal",
        records: 4,
      },
    ],
  },
  {
    id: "glasshouse",
    title: "The Glasshouse File",
    description:
      "A patron dies at a private gala where the invitation list hides a midnight meeting.",
    category: "High society",
    difficulty: "Advanced",
    status: "available",
    estimatedMinutes: 55,
    victim: {
      name: "Elena Hart",
      occupation: "Museum patron",
      cause: "Homicide, suspected poisoning",
    },
    incident: {
      location: "The Glasshouse Conservatory",
      date: "November 2, 2025",
      summary:
        "Elena Hart was found beside the closed conservatory after a benefit gala. Several guests appear under different names in the entry records.",
    },
    objectives: [
      "Establish the guests' real identities",
      "Trace who entered the conservatory",
      "Test the timeline against serving records",
    ],
    evidence: [
      {
        name: "Guest registry",
        description: "Invitations and check-ins",
        records: 36,
      },
      {
        name: "Service records",
        description: "Catering and delivery activity",
        records: 22,
      },
      {
        name: "Security notes",
        description: "Patrol observations",
        records: 11,
      },
    ],
  },
  {
    id: "harbor",
    title: "Harbor Lights",
    description:
      "A dockworker's death is reconstructed from shift logs and cargo movements.",
    category: "Maritime",
    difficulty: "Beginner",
    status: "completed",
    estimatedMinutes: 30,
    victim: {
      name: "Darren Pike",
      occupation: "Dockworker",
      cause: "Homicide, blunt force trauma",
    },
    incident: {
      location: "Pier 14",
      date: "August 11, 2025",
      summary:
        "Darren Pike was found beside a sealed container at dawn. Shift handovers place two people at the pier after it closed.",
    },
    objectives: [
      "Trace pier access",
      "Examine the cargo trail",
      "Resolve the gate record",
    ],
    evidence: [
      {
        name: "Access logs",
        description: "Recorded pier and office entries",
        records: 3,
      },
      {
        name: "Evidence register",
        description: "Cargo and gatehouse exhibits",
        records: 3,
      },
    ],
  },
  {
    id: "archive",
    title: "The Archive Key",
    description:
      "An archivist is murdered beside a sealed collection and a witness changes their story.",
    category: "Cold case",
    difficulty: "Intermediate",
    status: "completed",
    estimatedMinutes: 35,
    victim: {
      name: "Nadia Bell",
      occupation: "City archivist",
      cause: "Homicide, stab wound",
    },
    incident: {
      location: "Municipal Archive",
      date: "July 23, 2025",
      summary:
        "Nadia Bell was discovered in a restricted stack after requesting access to a decades-old property file.",
    },
    objectives: [
      "Trace restricted file access",
      "Compare witness statements",
      "Find the motive in the property records",
    ],
    evidence: [
      {
        name: "Archive requests",
        description: "Restricted collection access",
        records: 27,
      },
      {
        name: "Property files",
        description: "Historic ownership records",
        records: 31,
      },
    ],
  },
  {
    id: "blackout-protocol",
    title: "Blackout Protocol",
    description:
      "A systems engineer dies during a citywide outage with every camera offline.",
    category: "Conspiracy",
    difficulty: "Expert",
    status: "locked",
    estimatedMinutes: 70,
    victim: {
      name: "Soren Vale",
      occupation: "Grid systems engineer",
      cause: "Homicide, details sealed",
    },
    incident: {
      location: "Central Grid Control",
      date: "December 6, 2025",
      summary:
        "A planned outage became a crime scene. The case file is sealed in this preview.",
    },
    objectives: [
      "Review the outage sequence",
      "Map access to the control room",
      "Determine who altered the incident record",
    ],
    evidence: [
      { name: "Outage logs", description: "Grid event records", records: 48 },
      {
        name: "Access records",
        description: "Control room entries",
        records: 19,
      },
    ],
  },
];
export function getCaseFile(id: string): CaseFile | undefined {
  return caseFiles.find((file) => file.id === id);
}
