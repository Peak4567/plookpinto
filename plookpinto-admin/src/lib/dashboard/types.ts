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
  weekly: "Weekly KRI Warehouse Inbound Volume (Tons)",
  monthly: "Monthly KRI Warehouse Inbound Volume (Tons)",
  yearly: "Yearly KRI Warehouse Inbound Volume (Tons)",
};

export const EMPTY_SPARSE_CHART_DATA: MultiTimeframeChartData = {
  weekly: [
    { period: "Week 1", week: "Week 1", organic: 0, seasonal: 0 },
    { period: "Week 2", week: "Week 2", organic: 0, seasonal: 0 },
    { period: "Week 3", week: "Week 3", organic: 0, seasonal: 0 },
    { period: "Week 4", week: "Week 4", organic: 0, seasonal: 0 },
    { period: "Week 5", week: "Week 5", organic: 0, seasonal: 0 },
    { period: "Week 6", week: "Week 6", organic: 0, seasonal: 0 },
    { period: "Week 7", week: "Week 7", organic: 0, seasonal: 0 },
  ],
  monthly: [
    { period: "Jan", week: "Jan", organic: 0, seasonal: 0 },
    { period: "Feb", week: "Feb", organic: 0, seasonal: 0 },
    { period: "Mar", week: "Mar", organic: 0, seasonal: 0 },
    { period: "Apr", week: "Apr", organic: 0, seasonal: 0 },
    { period: "May", week: "May", organic: 0, seasonal: 0 },
    { period: "Jun", week: "Jun", organic: 0, seasonal: 0 },
    { period: "Jul", week: "Jul", organic: 0, seasonal: 0 },
    { period: "Aug", week: "Aug", organic: 0, seasonal: 0 },
    { period: "Sep", week: "Sep", organic: 0, seasonal: 0 },
    { period: "Oct", week: "Oct", organic: 0, seasonal: 0 },
    { period: "Nov", week: "Nov", organic: 0, seasonal: 0 },
    { period: "Dec", week: "Dec", organic: 0, seasonal: 0 },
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
    { period: "Week 1", week: "Week 1", organic: 3.2, seasonal: 4.8 },
    { period: "Week 2", week: "Week 2", organic: 4.5, seasonal: 5.2 },
    { period: "Week 3", week: "Week 3", organic: 5.1, seasonal: 6.0 },
    { period: "Week 4", week: "Week 4", organic: 4.8, seasonal: 5.8 },
    { period: "Week 5", week: "Week 5", organic: 6.2, seasonal: 7.1 },
    { period: "Week 6", week: "Week 6", organic: 7.0, seasonal: 8.3 },
    { period: "Week 7", week: "Week 7", organic: 8.4, seasonal: 10.2 },
  ],
  monthly: [
    { period: "Jan", week: "Jan", organic: 12.4, seasonal: 18.2 },
    { period: "Feb", week: "Feb", organic: 14.1, seasonal: 19.5 },
    { period: "Mar", week: "Mar", organic: 16.8, seasonal: 22.0 },
    { period: "Apr", week: "Apr", organic: 15.2, seasonal: 20.4 },
    { period: "May", week: "May", organic: 18.5, seasonal: 24.1 },
    { period: "Jun", week: "Jun", organic: 20.2, seasonal: 26.8 },
    { period: "Jul", week: "Jul", organic: 22.0, seasonal: 28.5 },
    { period: "Aug", week: "Aug", organic: 21.4, seasonal: 27.9 },
    { period: "Sep", week: "Sep", organic: 24.1, seasonal: 30.2 },
    { period: "Oct", week: "Oct", organic: 26.5, seasonal: 32.8 },
    { period: "Nov", week: "Nov", organic: 28.0, seasonal: 35.1 },
    { period: "Dec", week: "Dec", organic: 31.2, seasonal: 38.6 },
  ],
  yearly: [
    { period: "2022", week: "2022", organic: 142.0, seasonal: 198.5 },
    { period: "2023", week: "2023", organic: 185.4, seasonal: 245.0 },
    { period: "2024", week: "2024", organic: 230.1, seasonal: 295.8 },
    { period: "2025", week: "2025", organic: 289.6, seasonal: 352.4 },
    { period: "2026", week: "2026", organic: 340.8, seasonal: 412.0 },
  ],
};
