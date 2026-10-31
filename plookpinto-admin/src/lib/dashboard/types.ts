export type ChartTimeframe = "weekly" | "monthly" | "yearly";

export interface ProduceTonnagePoint {
  period: string;
  week?: string; // backward compatibility
  organic: number;
  seasonal: number;
}

export interface MultiTimeframeChartData {
  weekly: ProduceTonnagePoint[];
  monthly: ProduceTonnagePoint[];
  yearly: ProduceTonnagePoint[];
}

export interface InboundItem {
  id: string;
  name: string;
  weight: string;
  farm: string;
  temp: string;
  tempTag: "optimal" | "cooling" | "warning";
  status: string;
  statusType: "pass" | "pending";
  arrival: string;
}

export interface DashboardOverviewStats {
  gmvRevenue: string;
  gmvDelta: string;
  inboundTonnage: string;
  tonnageDelta: string;
  activeFarms: string;
  farmsDelta: string;
  qcPassRate: string;
  qcDelta: string;
  chartData: MultiTimeframeChartData;
  inboundFeed: InboundItem[];
}

export const CHART_TITLES: Record<ChartTimeframe, string> = {
  weekly: "สถิติผลผลิตรับเข้าคลัง KRI รายสัปดาห์ (ตัน)",
  monthly: "สถิติผลผลิตรับเข้าคลัง KRI รายเดือน (ตัน)",
  yearly: "สถิติผลผลิตรับเข้าคลัง KRI รายปี (ตัน)",
};

export const EMPTY_SPARSE_CHART_DATA: MultiTimeframeChartData = {
  weekly: [
    { period: "สัปดาห์ 1", week: "สัปดาห์ 1", organic: 0, seasonal: 0 },
    { period: "สัปดาห์ 2", week: "สัปดาห์ 2", organic: 0, seasonal: 0 },
    { period: "สัปดาห์ 3", week: "สัปดาห์ 3", organic: 0, seasonal: 0 },
    { period: "สัปดาห์ 4", week: "สัปดาห์ 4", organic: 0, seasonal: 0 },
    { period: "สัปดาห์ 5", week: "สัปดาห์ 5", organic: 0, seasonal: 0 },
    { period: "สัปดาห์ 6", week: "สัปดาห์ 6", organic: 0, seasonal: 0 },
    { period: "สัปดาห์ 7", week: "สัปดาห์ 7", organic: 0, seasonal: 0 },
  ],
  monthly: [
    { period: "ม.ค.", week: "ม.ค.", organic: 0, seasonal: 0 },
    { period: "ก.พ.", week: "ก.พ.", organic: 0, seasonal: 0 },
    { period: "มี.ค.", week: "มี.ค.", organic: 0, seasonal: 0 },
    { period: "เม.ย.", week: "เม.ย.", organic: 0, seasonal: 0 },
    { period: "พ.ค.", week: "พ.ค.", organic: 0, seasonal: 0 },
    { period: "มิ.ย.", week: "มิ.ย.", organic: 0, seasonal: 0 },
    { period: "ก.ค.", week: "ก.ค.", organic: 0, seasonal: 0 },
    { period: "ส.ค.", week: "ส.ค.", organic: 0, seasonal: 0 },
    { period: "ก.ย.", week: "ก.ย.", organic: 0, seasonal: 0 },
    { period: "ต.ค.", week: "ต.ค.", organic: 0, seasonal: 0 },
    { period: "พ.ย.", week: "พ.ย.", organic: 0, seasonal: 0 },
    { period: "ธ.ค.", week: "ธ.ค.", organic: 0, seasonal: 0 },
  ],
  yearly: [
    { period: "2022", week: "2022", organic: 0, seasonal: 0 },
    { period: "2023", week: "2023", organic: 0, seasonal: 0 },
    { period: "2024", week: "2024", organic: 0, seasonal: 0 },
    { period: "2025", week: "2025", organic: 0, seasonal: 0 },
    { period: "2026", week: "2026", organic: 0, seasonal: 0 },
  ],
};

export const DEFAULT_MULTI_CHART_DATA: MultiTimeframeChartData = {
  weekly: [
    { period: "สัปดาห์ 1", week: "สัปดาห์ 1", organic: 3.2, seasonal: 4.8 },
    { period: "สัปดาห์ 2", week: "สัปดาห์ 2", organic: 4.5, seasonal: 5.2 },
    { period: "สัปดาห์ 3", week: "สัปดาห์ 3", organic: 5.1, seasonal: 6.0 },
    { period: "สัปดาห์ 4", week: "สัปดาห์ 4", organic: 4.8, seasonal: 5.8 },
    { period: "สัปดาห์ 5", week: "สัปดาห์ 5", organic: 6.2, seasonal: 7.1 },
    { period: "สัปดาห์ 6", week: "สัปดาห์ 6", organic: 7.0, seasonal: 8.3 },
    { period: "สัปดาห์ 7", week: "สัปดาห์ 7", organic: 8.4, seasonal: 10.2 },
  ],
  monthly: [
    { period: "ม.ค.", week: "ม.ค.", organic: 12.4, seasonal: 18.2 },
    { period: "ก.พ.", week: "ก.พ.", organic: 14.1, seasonal: 19.5 },
    { period: "มี.ค.", week: "มี.ค.", organic: 16.8, seasonal: 22.0 },
    { period: "เม.ย.", week: "เม.ย.", organic: 15.2, seasonal: 20.4 },
    { period: "พ.ค.", week: "พ.ค.", organic: 18.5, seasonal: 24.1 },
    { period: "มิ.ย.", week: "มิ.ย.", organic: 20.2, seasonal: 26.8 },
    { period: "ก.ค.", week: "ก.ค.", organic: 22.0, seasonal: 28.5 },
    { period: "ส.ค.", week: "ส.ค.", organic: 21.4, seasonal: 27.9 },
    { period: "ก.ย.", week: "ก.ย.", organic: 24.1, seasonal: 30.2 },
    { period: "ต.ค.", week: "ต.ค.", organic: 26.5, seasonal: 32.8 },
    { period: "พ.ย.", week: "พ.ย.", organic: 28.0, seasonal: 35.1 },
    { period: "ธ.ค.", week: "ธ.ค.", organic: 31.2, seasonal: 38.6 },
  ],
  yearly: [
    { period: "2022", week: "2022", organic: 142.0, seasonal: 198.5 },
    { period: "2023", week: "2023", organic: 185.4, seasonal: 245.0 },
    { period: "2024", week: "2024", organic: 230.1, seasonal: 295.8 },
    { period: "2025", week: "2025", organic: 289.6, seasonal: 352.4 },
    { period: "2026", week: "2026", organic: 340.8, seasonal: 412.0 },
  ],
};
