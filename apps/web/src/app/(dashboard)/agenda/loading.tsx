import PageSkeleton from "@/components/product/page-skeleton";

/**
 * The Agenda as the menu opens it: the calendars and the people beside the month's days (M7, item G). A count of
 * hearings opens their list, which this shape stands for a moment too; within the calendars nothing loads a page.
 */
export default function Loading() {
  return <PageSkeleton shape="calendar" />;
}
