declare module 'virtual:radda-migrations' {
  const migrations: { name: string; sql: string }[];
  export default migrations;
}
