export const guides = {
  tour: { path: "/guide/tour/BREEDLOG-tour.pdf", label: "tour" },
  manual: { path: "/guide/za/BREEDLOG-manual.pdf", label: "manual" },
} as const;

export type Guide = keyof typeof guides;
export const guideIds = Object.keys(guides) as Guide[];

export type GuideCustomer = {
  email: string;
  tour: number;
  manual: number;
  lastDownload: string | null;
  membership: null | {
    period: "monthly" | "annual";
    status: "active" | "grace_period";
    until: string;
  };
};

export type GuideAnalytics = {
  anonymous: Record<Guide, number>;
  totals: Record<Guide, number>;
  free: GuideCustomer[];
  paid: GuideCustomer[];
};
