import PageSkeleton from "@/components/product/page-skeleton";

/** The firm's tasks: the list's bar, then the board of the firm's columns. */
export default function Loading() {
  return <PageSkeleton shape="board" numbers={0} />;
}
