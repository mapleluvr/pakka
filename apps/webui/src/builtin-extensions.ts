import {readFile} from "node:fs/promises";
import type {PocketProductOptions} from "./bootstrap.ts";

/** Trusted, fixed package assembly from the product build; independent SDK callers opt in explicitly. */
export async function assembleBuiltInExtensions(product:PocketProductOptions):Promise<PocketProductOptions> {
 const index=new URL("./extensions/index.json",import.meta.url);
 const entries:unknown=JSON.parse(await readFile(index,"utf8"));
 if(!Array.isArray(entries)||entries.some(entry=>typeof entry!=="string"||!/^[a-z][a-z0-9-]*\/dist\/webui\.js$/.test(entry)))throw Error("Invalid built-in extension index");
 let result=product;
 for(const entry of entries){
  const module=await import(new URL(entry,new URL("./extensions/",import.meta.url)).href);
  if(typeof module.assembleProduct!=="function")throw Error("Built-in extension lacks product assembly");
  result=await module.assembleProduct(result);
 }
 return result;
}
