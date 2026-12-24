export interface InvestigationDataset {
  caseId: string;
  description: string;
  statements: readonly string[];
}

const schema = [
  `CREATE TABLE locations (id INTEGER PRIMARY KEY, name VARCHAR NOT NULL, area VARCHAR NOT NULL)`,
  `CREATE TABLE victims (id INTEGER PRIMARY KEY, name VARCHAR NOT NULL, occupation VARCHAR, found_at TIMESTAMP NOT NULL, location_id INTEGER REFERENCES locations(id))`,
  `CREATE TABLE suspects (id INTEGER PRIMARY KEY, name VARCHAR NOT NULL, role VARCHAR NOT NULL, motive_note VARCHAR)`,
  `CREATE TABLE witnesses (id INTEGER PRIMARY KEY, name VARCHAR NOT NULL, relationship VARCHAR NOT NULL)`,
  `CREATE TABLE evidence (id INTEGER PRIMARY KEY, label VARCHAR NOT NULL, kind VARCHAR NOT NULL, collected_at TIMESTAMP NOT NULL, location_id INTEGER REFERENCES locations(id), suspect_id INTEGER REFERENCES suspects(id), detail VARCHAR NOT NULL)`,
  `CREATE TABLE interviews (id INTEGER PRIMARY KEY, person_type VARCHAR NOT NULL, person_id INTEGER NOT NULL, interviewed_at TIMESTAMP NOT NULL, statement VARCHAR NOT NULL)`,
  `CREATE TABLE access_logs (id INTEGER PRIMARY KEY, person_id INTEGER REFERENCES suspects(id), location_id INTEGER REFERENCES locations(id), entered_at TIMESTAMP NOT NULL, exited_at TIMESTAMP)`,
] as const;

const silentPlatform: InvestigationDataset = {
  caseId: "silent-platform",
  description: "Northline Terminal homicide records",
  statements: [
    ...schema,
    `INSERT INTO locations VALUES (1,'Platform Six','Terminal'),(2,'Supervisor Office','Terminal'),(3,'Signal Room','Operations'),(4,'Carriage 18','Rail')`,
    `INSERT INTO victims VALUES (1,'Jonah Reed','Station supervisor','2025-09-04 23:48:00',1)`,
    `INSERT INTO suspects VALUES (1,'Iris Chen','Dispatcher','Feared dismissal after schedule discrepancies'),(2,'Owen Marsh','Night guard','Debt connected to missing station funds'),(3,'Leah Price','Train conductor','Dispute over altered passenger counts'),(4,'Caleb Moss','Maintenance engineer','Reported sabotage before the death')`,
    `INSERT INTO witnesses VALUES (1,'Mina Solis','Kiosk attendant'),(2,'Felix Ward','Last train passenger'),(3,'Ruth Bell','Cleaner')`,
    `INSERT INTO evidence VALUES (1,'Unmarked tea cup','Physical','2025-09-05 00:02:00',2,1,'Residue found on the rim'),(2,'Altered shift sheet','Document','2025-09-05 00:18:00',2,2,'One hour erased from handover'),(3,'Carriage ticket','Document','2025-09-05 00:24:00',4,3,'Stamped after scheduled departure'),(4,'Signal override','Digital','2025-09-05 00:31:00',3,4,'Override recorded at 23:12')`,
    `INSERT INTO interviews VALUES (1,'suspect',1,'2025-09-05 09:10:00','I left the office before the last train.'),(2,'suspect',2,'2025-09-05 09:42:00','I was on platform duty at 23:30.'),(3,'suspect',3,'2025-09-05 10:15:00','The carriage was empty when I checked it.'),(4,'witness',1,'2025-09-05 11:00:00','I saw someone carry a cup toward the office.'),(5,'witness',2,'2025-09-05 11:25:00','The train stopped longer than usual.'),(6,'witness',3,'2025-09-05 12:05:00','The office door was unlocked after midnight.')`,
    `INSERT INTO access_logs VALUES (1,1,2,'2025-09-04 22:54:00','2025-09-04 23:22:00'),(2,2,1,'2025-09-04 23:01:00','2025-09-04 23:49:00'),(3,3,4,'2025-09-04 23:08:00','2025-09-04 23:40:00'),(4,4,3,'2025-09-04 23:05:00','2025-09-04 23:27:00'),(5,1,2,'2025-09-04 23:35:00','2025-09-04 23:44:00')`,
  ],
};

const harborLights: InvestigationDataset = {
  caseId: "harbor",
  description: "Pier 14 homicide records",
  statements: [
    ...schema,
    `INSERT INTO locations VALUES (1,'Pier 14','Harbor'),(2,'Cargo Office','Harbor'),(3,'Gatehouse','Harbor')`,
    `INSERT INTO victims VALUES (1,'Darren Pike','Dockworker','2025-08-11 05:20:00',1)`,
    `INSERT INTO suspects VALUES (1,'Mara Flint','Shift foreman','Dispute over missing cargo'),(2,'Theo Banks','Crane operator','Unpaid debt'),(3,'Nell Avery','Security officer','Changed access records')`,
    `INSERT INTO witnesses VALUES (1,'Jules Rowan','Ferry operator'),(2,'Samir Dale','Early shift worker')`,
    `INSERT INTO evidence VALUES (1,'Broken seal','Physical','2025-08-11 05:36:00',1,1,'Seal from container 42'),(2,'Shift ledger','Document','2025-08-11 05:42:00',2,2,'Handover time corrected by hand'),(3,'Gate camera still','Digital','2025-08-11 06:01:00',3,3,'Vehicle passed gate after closure')`,
    `INSERT INTO interviews VALUES (1,'suspect',1,'2025-08-11 10:10:00','The cargo was sealed at midnight.'),(2,'suspect',2,'2025-08-11 10:45:00','I left before the gate closed.'),(3,'witness',1,'2025-08-11 11:15:00','I heard a crane moving after midnight.')`,
    `INSERT INTO access_logs VALUES (1,1,1,'2025-08-11 00:05:00','2025-08-11 00:44:00'),(2,2,2,'2025-08-11 00:12:00','2025-08-11 00:58:00'),(3,3,3,'2025-08-11 00:30:00','2025-08-11 01:15:00')`,
  ],
};

export const investigationDatasets: Readonly<
  Record<string, InvestigationDataset>
> = {
  [silentPlatform.caseId]: silentPlatform,
  [harborLights.caseId]: harborLights,
};
export function getInvestigationDataset(
  caseId: string,
): InvestigationDataset | undefined {
  return investigationDatasets[caseId];
}
