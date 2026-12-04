import PageSkeleton from "@/components/product/page-skeleton";

/** The Funil: its three numbers, then the board of the area's stages. */
export default function Loading() {
  return <PageSkeleton shape="board" numbers={3} />;
}
