export type DeviceAccount = {
  userId: string;
  name: string;
  email: string;
  status: string;
  role: string;
  isOwner: boolean;
  lastSeen: string;
  firstSeen: string;
  platform: string;
  screen: string;
  timezone: string;
  language?: string;
  touchPoints: number;
  userAgent: string;
};

export type DeviceCluster = {
  id: string;
  kind: "device" | "phone" | "network";
  title: string;
  detail: string;
  signal: string;
  accounts: DeviceAccount[];
};
