import { advance, generateBracket, LEGENDS, pickCodes, tourForCode, halfForCode, type Draw, type Match, type Pick, type Player, type Tournament, type PickWindow } from '../../../../packages/engine/src';

export interface Profile { userId: string; displayName: string; isAdmin: boolean; timezone: string }
export interface Lobby { id: string; name: string; owner: string; inviteCode: string; description: string; color: string }
export interface Membership { lobbyId: string; userId: string }
export interface GameData { tournaments: Tournament[]; draws: Draw[]; players: Player[]; matches: Match[]; windows: PickWindow[]; picks: Pick[]; lobbies: Lobby[]; memberships: Membership[]; profiles: Profile[]; publicScores?:{userId:string;tournamentId:string;round:number;points:number;wins:number}[] }
export const DEMO_NOW = Date.parse('2027-01-21T09:00:00Z');
const men = [
  ['Jannik Sinner','ITA'],['Novak Djokovic','SRB'],['Taylor Fritz','USA'],['Jack Draper','GBR'],['Casper Ruud','NOR'],['Andrey Rublev','RUS'],['Tommy Paul','USA'],['Lorenzo Musetti','ITA'],['Ben Shelton','USA'],['Alex de Minaur','AUS'],['Frances Tiafoe','USA'],['Karen Khachanov','RUS'],['Arthur Fils','FRA'],['Sebastian Korda','USA'],['Ugo Humbert','FRA'],['Jakub Menšík','CZE'],
  ['Carlos Alcaraz','ESP'],['Alexander Zverev','GER'],['Daniil Medvedev','RUS'],['Holger Rune','DEN'],['Stefanos Tsitsipas','GRE'],['Félix Auger-Aliassime','CAN'],['Hubert Hurkacz','POL'],['Jiří Lehečka','CZE'],['Francisco Cerúndolo','ARG'],['Alejandro Davidovich Fokina','ESP'],['Denis Shapovalov','CAN'],['Matteo Berrettini','ITA'],['Grigor Dimitrov','BUL'],['Alexei Popyrin','AUS'],['Brandon Nakashima','USA'],['João Fonseca','BRA'],
];
const women = [
  ['Aryna Sabalenka','BLR'],['Coco Gauff','USA'],['Elena Rybakina','KAZ'],['Zheng Qinwen','CHN'],['Jasmine Paolini','ITA'],['Jessica Pegula','USA'],['Emma Navarro','USA'],['Mirra Andreeva','RUS'],['Diana Shnaider','RUS'],['Marta Kostyuk','UKR'],['Donna Vekić','CRO'],['Madison Keys','USA'],['Anna Kalinskaya','RUS'],['Katie Boulter','GBR'],['Linda Nosková','CZE'],['Beatriz Haddad Maia','BRA'],
  ['Iga Świątek','POL'],['Paula Badosa','ESP'],['Karolína Muchová','CZE'],['Ons Jabeur','TUN'],['Elina Svitolina','UKR'],['Daria Kasatkina','AUS'],['Liudmila Samsonova','RUS'],['Maria Sakkari','GRE'],['Jelena Ostapenko','LAT'],['Ekaterina Alexandrova','RUS'],['Leylah Fernandez','CAN'],['Emma Raducanu','GBR'],['Amanda Anisimova','USA'],['Danielle Collins','USA'],['Naomi Osaka','JPN'],['Belinda Bencic','SUI'],
];
export function createDemo(): GameData {
  const tournaments: Tournament[] = [
    { id:'ao-2027', name:'Australian Open', season:2027, level:'SLAM', format:'COMBINED', startsOn:'2027-01-17', endsOn:'2027-01-31', timezone:'Australia/Melbourne', status:'live', city:'Melbourne, Australia', surface:'Hard court', scoringConfig:LEGENDS },
    { id:'rotterdam-2027', name:'Rotterdam Open', season:2027, level:'500', format:'ATP_ONLY', startsOn:'2027-02-08', endsOn:'2027-02-14', timezone:'Europe/Amsterdam', status:'open', city:'Rotterdam, Netherlands', surface:'Indoor hard', scoringConfig:LEGENDS },
    { id:'iw-2027', name:'Indian Wells', season:2027, level:'1000', format:'COMBINED', startsOn:'2027-03-03', endsOn:'2027-03-14', timezone:'America/Los_Angeles', status:'setup', city:'Indian Wells, USA', surface:'Hard court', scoringConfig:LEGENDS },
    { id:'doha-2027', name:'Qatar Open', season:2027, level:'1000', format:'WTA_ONLY', startsOn:'2027-02-07', endsOn:'2027-02-13', timezone:'Asia/Qatar', status:'open', city:'Doha, Qatar', surface:'Hard court', scoringConfig:LEGENDS },
  ];
  const players: Player[] = [], draws: Draw[] = []; let matches: Match[] = []; const windows: PickWindow[] = [], picks: Pick[] = [];
  for (const tournament of tournaments.filter(t=>t.status !== 'setup')) {
    for (const tour of (tournament.format === 'COMBINED' ? ['ATP','WTA'] : tournament.format === 'ATP_ONLY' ? ['ATP'] : ['WTA']) as ('ATP'|'WTA')[]) {
      const size = tournament.level === 'SLAM' ? 128 : 32;
      const draw: Draw = { id:`${tournament.id}-${tour}`, tournamentId:tournament.id, tour, drawSize:size, bracketSize:size, bestOf:tour === 'ATP' && tournament.level === 'SLAM' ? 5 : 3 };
      draws.push(draw);
      const names = tour === 'ATP' ? men : women;
      const entries = Array.from({ length:size },(_,i) => {
        const known = size === 128 ? i % 4 === 0 ? Math.floor(i/4) : -1 : i;
        const id = known >= 0 ? `${tour}-${known}` : `${draw.id}-qualifier-${i}`;
        if (!players.some(p=>p.id === id)) players.push({ id, name:known >= 0 ? names[known][0] : `Demo qualifier ${String(i+1).padStart(3,'0')}`, country:known >= 0 ? names[known][1] : 'INT', tour, seed:known >= 0 && known < 16 ? known+1 : undefined });
        return { position:i+1, playerId:id };
      });
      let bracket = generateBracket(draw, entries);
      const currentRound = size === 128 ? 3 : 1;
      for (let r = 1; r < currentRound; r++) {
        for (const raw of bracket.filter(m=>m.round === r)) {
          const completed: Match = { ...raw, status:'completed', winner:'A', sets:draw.bestOf === 5 ? [{a:6,b:3},{a:6,b:4},{a:6,b:raw.matchNo%3+2}] : [{a:6,b:3},{a:6,b:raw.matchNo%3+2}], court:raw.matchNo%2 ? 'Rod Laver Arena' : 'Margaret Court Arena', source:'feed', updatedAt:new Date(DEMO_NOW-30*60_000).toISOString() };
          bracket = advance(completed, bracket.map(m=>m.id === completed.id ? completed : m));
        }
      }
      bracket = bracket.map(m=>m.round === currentRound ? { ...m, status:'scheduled', scheduledAt:new Date(DEMO_NOW + (tour === 'ATP' ? 7 : 9)*3_600_000 + (m.matchNo-1)*15*60_000).toISOString(), court:m.matchNo%2 ? 'Rod Laver Arena' : 'Margaret Court Arena' } : m);
      // A deliberately delayed R2 feeder exercises placeholder/conditional selection.
      if (size === 128 && tour === 'ATP') {
        bracket = bracket.map(m=>m.round === 2 && m.matchNo === 13 ? { ...m, status:'suspended', winner:undefined, sets:[{a:6,b:4},{a:3,b:6}], liveSet:{a:2,b:1} } : m.round === 3 && m.matchNo === 7 ? { ...m, playerA:null } : m);
      }
      for (let r = 1; r <= Math.log2(size); r++) windows.push({ drawId:draw.id, round:r, opensAt:r <= currentRound ? new Date(DEMO_NOW-24*3_600_000).toISOString() : undefined, locksAt:r < currentRound ? new Date(DEMO_NOW-12*3_600_000).toISOString() : r === currentRound ? new Date(DEMO_NOW+(tour === 'ATP' ? 7 : 9)*3_600_000-60_000).toISOString() : undefined, locked:r<currentRound, openedEarly:tour === 'ATP' && r === 3 });
      matches.push(...bracket);
    }
  }
  const profiles: Profile[] = ['Alex Morgan','Jamie Chen','Sofia Martinez','Oliver Williams','Priya Patel','Sam Davis','Charlie Wilson','Emma Thompson'].map((name,i)=>({ userId:i === 0 ? 'demo-you' : `demo-${i}`, displayName:name, isAdmin:i === 0, timezone:'America/New_York' }));
  for (const [i, profile] of profiles.entries()) {
    for (let round = 1; round <= 3; round++) {
      for (const code of pickCodes('COMBINED')) {
        if (i === 0 && round === 3 && code === 'W2') continue;
        const draw = draws.find(d=>d.tournamentId === 'ao-2027' && d.tour === tourForCode(code))!;
        const pool = matches.filter(m=>m.drawId === draw.id && m.round === round && m.half === halfForCode(code) && m.playerA);
        const match = pool[(i*2 + (round-1)*i) % pool.length];
        picks.push({ id:`${profile.userId}-${draw.id}-${round}-${code}`, userId:profile.userId, tournamentId:'ao-2027', drawId:draw.id, round, code, matchId:match.id, side:'A', playerId:match.playerA, isAuto:i===5 && round===3, updatedAt:new Date(DEMO_NOW-60_000).toISOString() });
      }
    }
  }
  const lobbies: Lobby[] = [
    { id:'legends-lounge', name:'The Legends Lounge', owner:'demo-you', inviteCode:'LEGENDS27', description:'Good friends. Great tennis. A little friendly rivalry.', color:'green' },
    { id:'baseline-bandits', name:'Baseline Bandits', owner:'demo-1', inviteCode:'BASELINE', description:'For the ones who never miss a Grand Slam.', color:'clay' },
  ];
  return { tournaments, draws, players, matches, windows, picks, profiles, lobbies, memberships:lobbies.flatMap((l,i)=>profiles.slice(0,i===0 ? 8 : 5).map(p=>({ lobbyId:l.id, userId:p.userId }))) };
}
