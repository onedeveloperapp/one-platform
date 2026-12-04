import PageSkeleton from "@/components/product/page-skeleton";

/** Marketing's segments: the card of the term and the rows of the segments. */
export default function Loading() {
  return <PageSkeleton shape="list" numbers={0} rows={4} />;
}
