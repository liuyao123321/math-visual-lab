declare module "@free-tutor-runtime" {
  export function freeTutorKey(): string;
  export function allowFreeTutorRequest(request: Request): Promise<boolean>;
}
