import PageSkeleton from "@/components/product/page-skeleton";

/** Equipe's Time: three numbers, the list's bar, then the roster. */
export default function Loading() {
  return <PageSkeleton shape="list" numbers={3} />;
}
