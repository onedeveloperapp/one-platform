import PageSkeleton from "@/components/product/page-skeleton";

/** Equipe's vacancies: the vacancy, then the board of its candidates. */
export default function Loading() {
  return <PageSkeleton shape="board" numbers={0} />;
}
