// The planes a tail number was on before (scripts/build-aircraft.ts), from the
// FAA's list of those taken off its register. Its names for them are kept
// only through the list here: it has homebuilt planes under the names of the
// people who built them, and this repo is public. A plane that isn't one of
// these is left out.

/** How the apps draw one: what kind of plane it is, seen from the side. */
type Shape =
  | 'BALLOON'
  | 'BIPLANE'
  | 'FOUR_ENGINE_JET'
  | 'FOUR_ENGINE_PROPLINER'
  | 'HELICOPTER'
  | 'HIGH_WING'
  | 'HIGH_WING_TAILDRAGGER'
  | 'JET'
  | 'LIGHT_TWIN'
  | 'LOW_WING'
  | 'LOW_WING_TAILDRAGGER'
  | 'PROPLINER'
  | 'TAIL_ENGINE_JET';

export interface EarlierType {
  /** Douglas DC-2. */
  name: string;
  /** DC-2, where people call it that. */
  shortName: string;
  /** Null for one that's like none of them. */
  shape: Shape | null;
  /** About how long it is, in metres; how wide, for a balloon. */
  length: number;
  /** An airliner, a warbird or another that's a surprise on an airline's tail. */
  notable: boolean;
}

type Row = [maker: RegExp, model: RegExp, name: string, shape: Shape | null, length: number];

/** With the maker's name before `|`, when people say the rest by itself. */
const NOTABLE: Row[] = [
  // Airliners.
  [/^DOUGLAS$/u, /^DC-?2$/u, 'Douglas |DC-2', 'PROPLINER', 18.9],
  [/^DOUGLAS$/u, /^DC-?3|^C-?47|^R4D/u, 'Douglas |DC-3', 'PROPLINER', 19.7],
  [/^DOUGLAS$/u, /^DC-4|^C-?54/u, 'Douglas |DC-4', 'FOUR_ENGINE_PROPLINER', 28.6],
  [/^DOUGLAS$/u, /^DC-6/u, 'Douglas |DC-6', 'FOUR_ENGINE_PROPLINER', 32],
  [/^DOUGLAS$/u, /^DC-7/u, 'Douglas |DC-7', 'FOUR_ENGINE_PROPLINER', 33.2],
  [/DOUGLAS$/u, /^DC-8-[67]/u, 'Douglas |DC-8', 'FOUR_ENGINE_JET', 57.1],
  [/DOUGLAS$/u, /^DC-8/u, 'Douglas |DC-8', 'FOUR_ENGINE_JET', 45.9],
  [/DOUGLAS$/u, /^DC-9-8/u, 'McDonnell Douglas |MD-80', 'TAIL_ENGINE_JET', 45],
  [/DOUGLAS$/u, /^DC-9/u, 'McDonnell Douglas |DC-9', 'TAIL_ENGINE_JET', 36.4],
  [/DOUGLAS$/u, /^DC-10/u, 'McDonnell Douglas |DC-10', null, 55.5],
  [/^BOEING$/u, /^707-/u, 'Boeing |707', 'FOUR_ENGINE_JET', 46.6],
  [/^BOEING$/u, /^720-/u, 'Boeing |720', 'FOUR_ENGINE_JET', 41.7],
  [/^BOEING$/u, /^727-(30C|51)/u, 'Boeing |727', 'TAIL_ENGINE_JET', 40.6],
  [/^BOEING$/u, /^727-/u, 'Boeing |727', 'TAIL_ENGINE_JET', 46.7],
  [/^BOEING$/u, /^737-2/u, 'Boeing |737-200', 'JET', 30.5],
  [/^BOEING$/u, /^737-3/u, 'Boeing |737-300', 'JET', 33.4],
  [/^BOEING$/u, /^737-5/u, 'Boeing |737-500', 'JET', 31],
  [/^BOEING$/u, /^757-2/u, 'Boeing |757', 'JET', 47.3],
  [/^AIRBUS/u, /^A300/u, 'Airbus |A300', 'JET', 53.6],
  [/^LOCKHEED$/u, /^749/u, 'Lockheed |Constellation', 'FOUR_ENGINE_PROPLINER', 29],
  [/^LOCKHEED$/u, /^12A/u, 'Lockheed Electra Junior', 'PROPLINER', 11.1],
  [/^LOCKHEED$/u, /^(ORION )?9/u, 'Lockheed Orion', 'LOW_WING_TAILDRAGGER', 8.6],
  [/^CONVAIR$/u, /^240/u, 'Convair 240', null, 22.8],
  [/^CURTISS/u, /^C-46/u, 'Curtiss C-46', 'PROPLINER', 23.3],
  [/^BRITISH AEROSPACE$/u, /^BAE 146/u, 'British Aerospace 146', null, 28.6],
  [/^AEROSPATIALE$/u, /^ATR ?72/u, 'ATR 72', null, 27.2],
  [/^AEROSPATIALE$/u, /^ATR ?42/u, 'ATR 42', null, 22.7],
  [/^FOKKER$/u, /^F\.28/u, 'Fokker F28', 'TAIL_ENGINE_JET', 29.6],
  [/^BOMBARDIER/u, /^CL-600-2B19/u, 'Bombardier CRJ', 'TAIL_ENGINE_JET', 26.8],
  [/^(DEHAVILLAND|BOEING)$/u, /^DHC-8/u, 'De Havilland Dash 8', null, 22.3],
  [/^DEHAVILLAND$/u, /^DHC-6/u, 'De Havilland Twin Otter', null, 15.8],
  [/^NORTHROP$/u, /^DELTA/u, 'Northrop Delta', 'LOW_WING_TAILDRAGGER', 10.1],
  [/^VULTEE$/u, /^V-1A/u, 'Vultee V-1', 'LOW_WING_TAILDRAGGER', 11.3],
  // From the armed forces.
  [/^LOCKHEED$/u, /^P-38/u, 'Lockheed |P-38 Lightning', null, 11.5],
  [/^LOCKHEED$/u, /^P2V/u, 'Lockheed Neptune', null, 23.8],
  [/^LOCKHEED$/u, /^P-3/u, 'Lockheed P-3 Orion', null, 35.6],
  [/^NORTH AMERICAN$/u, /^P-51/u, 'North American |P-51 Mustang', 'LOW_WING_TAILDRAGGER', 9.8],
  [/^NORTH AMERICAN$/u, /^SNJ/u, 'North American Texan', 'LOW_WING_TAILDRAGGER', 8.8],
  [/^GRUMMAN$/u, /^FM-2/u, 'Grumman Wildcat', null, 8.8],
  [/^GRUMMAN$/u, /^S2F/u, 'Grumman Tracker', null, 13.3],
  [/^DOUGLAS$/u, /^A-24/u, 'Douglas Dauntless', 'LOW_WING_TAILDRAGGER', 10.1],
  [/^FAIRCHILD$/u, /^C-82/u, 'Fairchild Packet', null, 23.5],
  [/^FAIRCHILD$/u, /^C-119/u, 'Fairchild Flying Boxcar', null, 26.4],
  [/^DEHAVILLAND$/u, /^CARIBOU/u, 'De Havilland Caribou', null, 22.1],
  [/VULTEE$|^CONVAIR$/u, /^BT-13/u, 'Vultee Valiant', 'LOW_WING_TAILDRAGGER', 8.8],
  [/^CESSNA$/u, /^(T-50|UC-78|AT-17)/u, 'Cessna Bobcat', 'PROPLINER', 10],
  [/^BOEING$/u, /^([AB]75|E75)/u, 'Boeing |Stearman', 'BIPLANE', 7.6],
  [/^BELL/u, /^UH-1/u, 'Bell |Huey', 'HELICOPTER', 12.8],
  // Biplanes and balloons.
  [/^WACO$/u, /^(YKS|ZGC|ZQC|ZKS|YQC|UKC)/u, 'Waco biplane', 'BIPLANE', 7.7],
  [/^WACO$/u, /^(UPF|RNF|GXE)/u, 'Waco biplane', 'BIPLANE', 7.2],
  [/^DEHAVILLAND$/u, /^DH82/u, 'De Havilland |Tiger Moth', 'BIPLANE', 7.3],
  [
    /TRAVEL AIR|^CURTISS WRIGHT$/u,
    /^(TRAVEL AIR )?(2000|4000)/u,
    'Travel Air biplane',
    'BIPLANE',
    7.4,
  ],
  [
    /^(SEMCO BALLOON|BALLOON WORKS|RAVEN|CAMERON BALLOONS US)$/u,
    /./u,
    'Hot-air |balloon',
    'BALLOON',
    15,
  ],
];

const OTHERS: Row[] = [
  // Light planes.
  [/^CESSNA$/u, /^1[24]0/u, 'Cessna 140', 'HIGH_WING_TAILDRAGGER', 6.6],
  [/^(CESSNA|REIMS)$/u, /^(CESSNA F)?150/u, 'Cessna 150', 'HIGH_WING', 7.3],
  [/^(CESSNA|REIMS)$/u, /^(CESSNA F|A)?152/u, 'Cessna 152', 'HIGH_WING', 7.3],
  [/^CESSNA$/u, /^170/u, 'Cessna 170', 'HIGH_WING_TAILDRAGGER', 7.6],
  [/^CESSNA$/u, /^R?172/u, 'Cessna 172', 'HIGH_WING', 8.2],
  [/^CESSNA$/u, /^177/u, 'Cessna Cardinal', 'HIGH_WING', 8.3],
  [/^CESSNA$/u, /^180/u, 'Cessna 180', 'HIGH_WING_TAILDRAGGER', 7.9],
  [/^CESSNA$/u, /^(TR|T)?182/u, 'Cessna 182', 'HIGH_WING', 8.8],
  [/^CESSNA$/u, /^A?185/u, 'Cessna 185', 'HIGH_WING_TAILDRAGGER', 7.9],
  [/^CESSNA$/u, /^[AT]188/u, 'Cessna crop duster', 'LOW_WING_TAILDRAGGER', 8],
  [/^CESSNA$/u, /^(TU|U|T)?206/u, 'Cessna 206', 'HIGH_WING', 8.6],
  [/^CESSNA$/u, /^T?207/u, 'Cessna 207', 'HIGH_WING', 9.7],
  [/^CESSNA$/u, /^208/u, 'Cessna Caravan', 'HIGH_WING', 12.7],
  [/^CESSNA$/u, /^T?210/u, 'Cessna 210', 'HIGH_WING', 8.6],
  [/^CESSNA$/u, /^T?3[124]0/u, 'Cessna 310', 'LIGHT_TWIN', 9.4],
  [/^CESSNA$/u, /^4(02|14|21|25|41)/u, 'Cessna twin', 'LIGHT_TWIN', 11.1],
  [/^PIPER|^TAYLOR$/u, /^J-?[23]/u, 'Piper Cub', 'HIGH_WING_TAILDRAGGER', 6.8],
  [/^PIPER/u, /^J[45]/u, 'Piper Cub', 'HIGH_WING_TAILDRAGGER', 6.9],
  [/^PIPER/u, /^PA-1[1-8]/u, 'Piper Super Cub', 'HIGH_WING_TAILDRAGGER', 6.9],
  [/^PIPER/u, /^PA-2[02]/u, 'Piper Pacer', 'HIGH_WING_TAILDRAGGER', 6.2],
  [/^PIPER/u, /^PA-25/u, 'Piper crop duster', 'LOW_WING_TAILDRAGGER', 7.5],
  [/^PIPER/u, /^PA-2[48]/u, 'Piper Cherokee', 'LOW_WING', 7.3],
  [/^PIPER/u, /^PA-32/u, 'Piper Lance', 'LOW_WING', 8.5],
  [/^PIPER/u, /^PA-38/u, 'Piper Tomahawk', 'LOW_WING', 7],
  [/^PIPER/u, /^PA-23/u, 'Piper Aztec', 'LIGHT_TWIN', 9.5],
  [/^PIPER/u, /^PA-(34|44)/u, 'Piper Seneca', 'LIGHT_TWIN', 8.7],
  [/^PIPER/u, /^PA-(31|42)/u, 'Piper Navajo', 'LIGHT_TWIN', 10.5],
  [/^AERONCA$/u, /^C-3/u, 'Aeronca C-3', 'HIGH_WING_TAILDRAGGER', 6.1],
  [/^AERONCA$/u, /./u, 'Aeronca light plane', 'HIGH_WING_TAILDRAGGER', 6.4],
  [/^INTERSTATE$/u, /^S-1/u, 'Interstate Cadet', 'HIGH_WING_TAILDRAGGER', 7.3],
  [/^STINSON$/u, /^108/u, 'Stinson Voyager', 'HIGH_WING_TAILDRAGGER', 7.7],
  [/^STINSON$/u, /^10/u, 'Stinson 10', 'HIGH_WING_TAILDRAGGER', 6.6],
  [/^STINSON$/u, /^SR/u, 'Stinson Reliant', 'HIGH_WING_TAILDRAGGER', 8.4],
  [/^TAYLORCRAFT$/u, /./u, 'Taylorcraft', 'HIGH_WING_TAILDRAGGER', 6.7],
  [/^LUSCOMBE$/u, /^8/u, 'Luscombe Silvaire', 'HIGH_WING_TAILDRAGGER', 6.1],
  [/^PORTERFIELD$/u, /./u, 'Porterfield Collegiate', 'HIGH_WING_TAILDRAGGER', 6.9],
  [/^CHAMPION$/u, /^7/u, 'Champion', 'HIGH_WING_TAILDRAGGER', 6.7],
  [/^MAULE$/u, /./u, 'Maule light plane', 'HIGH_WING_TAILDRAGGER', 6.9],
  [/^DEHAVILLAND$/u, /DHC-2/u, 'De Havilland Beaver', 'HIGH_WING_TAILDRAGGER', 9.2],
  [/^HOWARD AIRCRAFT$/u, /^DGA-15/u, 'Howard DGA-15', 'HIGH_WING_TAILDRAGGER', 7.6],
  [/^BEECH$/u, /^([ABJP]?35|35-|A?36|F33|C-45J$)/u, 'Beechcraft Bonanza', 'LOW_WING', 7.7],
  [/^BEECH$/u, /^[AC]?2[34]/u, 'Beechcraft Musketeer', 'LOW_WING', 7.8],
  [/^BEECH$/u, /^77/u, 'Beechcraft Skipper', 'LOW_WING', 7.3],
  [/^(BEECH|RAYTHEON AIRCRAFT COMPANY)$/u, /^(95-|58)/u, 'Beechcraft Baron', 'LIGHT_TWIN', 9],
  [/^BEECH$/u, /^([CDE]18|[UT]?C-45[HJ])/u, 'Beechcraft Twin Beech', 'PROPLINER', 10.4],
  [
    /^(BEECH|RAYTHEON.*|HAWKER BEECHCRAFT CORP)$/u,
    /^[AB]?(200|300)/u,
    'Beechcraft King Air',
    'LIGHT_TWIN',
    13.3,
  ],
  [
    /^(GRUMMAN AMERICAN.*|AMERICAN|GULFSTREAM AMERICAN CORP)$/u,
    /^AA-/u,
    'Grumman American light plane',
    'LOW_WING',
    6.4,
  ],
  [/^MOONEY$/u, /^M20/u, 'Mooney', 'LOW_WING', 7.1],
  [/^GLOBE$/u, /^GC-1/u, 'Globe Swift', 'LOW_WING_TAILDRAGGER', 6.4],
  [/^NORTH AMERICAN$/u, /^NAVION/u, 'North American Navion', 'LOW_WING', 8.4],
  [/^ENGINEERING & RESEARCH$/u, /415/u, 'Ercoupe', 'LOW_WING', 6.3],
  [/^RYAN AERONAUTICAL$/u, /^ST/u, 'Ryan trainer', 'LOW_WING_TAILDRAGGER', 6.6],
  [/^FAIRCHILD/u, /^(M-62|PT-23)/u, 'Fairchild trainer', 'LOW_WING_TAILDRAGGER', 8.5],
  // Crop dusters.
  [
    /^(AERO COMMANDER|ROCKWELL INTERNATIONAL|AYRES CORPORATION|NORTH AMERICAN ROCKWELL|THRUSH AIRCRAFT INC)$/u,
    /^S-?2R/u,
    'Thrush crop duster',
    'LOW_WING_TAILDRAGGER',
    9,
  ],
  [/^AIR TRACTOR INC$/u, /^AT-/u, 'Air Tractor crop duster', 'LOW_WING_TAILDRAGGER', 9],
  // Helicopters.
  [/^BELL/u, /^47/u, 'Bell 47 helicopter', 'HELICOPTER', 9.6],
  [/^BELL/u, /^206/u, 'Bell JetRanger helicopter', 'HELICOPTER', 9.5],
  [/^BELL/u, /^(204|222|4\d\d)/u, 'Bell helicopter', 'HELICOPTER', 12.8],
  [/^HUGHES/u, /^(HUGHES )?(369|500|269)/u, 'Hughes helicopter', 'HELICOPTER', 7],
  [/^SCHWEIZER$/u, /^269/u, 'Schweizer helicopter', 'HELICOPTER', 6.8],
  [/^SIKORSKY$/u, /^(S-|UH|H-|R-|HSS)/u, 'Sikorsky helicopter', 'HELICOPTER', 13.2],
  [/^ROBINSON/u, /^R22/u, 'Robinson R22 helicopter', 'HELICOPTER', 6.6],
  [/^ROBINSON/u, /^R44/u, 'Robinson R44 helicopter', 'HELICOPTER', 9],
  [/^BRANTLY$/u, /^B-2/u, 'Brantly helicopter', 'HELICOPTER', 6.6],
];

const typeOf = ([, , name, shape, length]: Row, notable: boolean): EarlierType => ({
  name: name.replace('|', ''),
  shortName: name.split('|').at(-1) ?? name,
  shape,
  length,
  notable,
});

/** What a plane was, by the FAA's names for its maker and model; undefined for one that isn't on the list. */
export function earlierTypeOf(maker: string, model: string): EarlierType | undefined {
  const matches = ([makers, models]: Row) => makers.test(maker) && models.test(model);
  const notable = NOTABLE.find((row) => matches(row));
  const found = notable ?? OTHERS.find((row) => matches(row));
  return found === undefined ? undefined : typeOf(found, notable !== undefined);
}
