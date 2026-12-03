import PageSkeleton from "@/components/product/page-skeleton";

/** The firm's POPs: what pulls each, then the list. */
export default function Loading() {
  return <PageSkeleton shape="list" numbers={4} rows={5} />;
}
