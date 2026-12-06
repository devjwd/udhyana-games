export interface RemoteVideoCommand {
  url: string;
  title?: string;
  loop?: boolean;
  autoClose?: boolean;
  timestamp: number;
}

export interface StationTestCommand {
  testType: 'LOCATE' | 'WARNING' | 'EXPIRED' | 'RELOAD';
  label?: string;
  timestamp: number;
}

interface StationRuntimeState {
  activeStaffCalls: Map<string, { stationName: string; time: Date }>;
  activeTestCommands: Map<string, StationTestCommand>;
  activeStationVideos: Map<string, RemoteVideoCommand>;
  activeStationHeartbeats: Map<string, { lastSeen: number; ip: string }>;
}

const globalForStationState = globalThis as typeof globalThis & {
  __udhyanaStationState?: StationRuntimeState;
};

export const stationState =
  globalForStationState.__udhyanaStationState ??
  (globalForStationState.__udhyanaStationState = {
    activeStaffCalls: new Map(),
    activeTestCommands: new Map(),
    activeStationVideos: new Map(),
    activeStationHeartbeats: new Map(),
  });
