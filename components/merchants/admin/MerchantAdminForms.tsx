"use client";

import { useActionState, useId, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import {
  deleteMerchant,
  deleteOffer,
  deleteOption,
  importFromSheet,
  saveMerchant,
  saveOffer,
  saveOption,
  type AdminFormState,
} from "@/app/merchants/manage/actions";
import styles from "./merchant-admin.module.css";

export interface OptionChoice {
  id: string;
  nameZh: string;
}

/** Values a form starts with; after a failed save the submitted values take over so nothing is lost. */
function initial(state: AdminFormState, defaults: Record<string, string>) {
  const values = state.values ?? defaults;
  return {
    text: (name: string) => values[name] ?? "",
    checked: (name: string) => (state.values ? state.values[name] === "on" : defaults[name] === "on"),
  };
}

function Field({
  state,
  name,
  label,
  hint,
  children,
}: {
  state: AdminFormState;
  name: string;
  label: string;
  hint?: string;
  children: (props: { id: string; name: string; "aria-invalid"?: true; "aria-describedby"?: string }) => ReactNode;
}) {
  const t = useTranslations("merchantAdmin");
  const id = useId();
  const error = state.error?.field === name ? t(`errors.${state.error.code}`) : null;
  const describedBy = [hint ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean).join(" ") || undefined;
  return (
    <div className={styles.field}>
      <label htmlFor={id}>{label}</label>
      {children({ id, name, "aria-invalid": error ? true : undefined, "aria-describedby": describedBy })}
      {hint ? <p id={`${id}-hint`} className={styles.hint}>{hint}</p> : null}
      {error ? <p id={`${id}-error`} className={styles.fieldError}>{error}</p> : null}
    </div>
  );
}

function Feedback({ state, pending }: { state: AdminFormState; pending: boolean }) {
  const t = useTranslations("merchantAdmin");
  if (pending) return null;
  // Field errors show next to the field; others (permission, not found, server) show here.
  if (state.error) {
    return (
      <p className={`${styles.feedback} ${styles.feedbackError}`} role="alert">
        {state.error.field ? t("errors.fixFields") : t(`errors.${state.error.code}`)}
      </p>
    );
  }
  return state.saved ? <p className={styles.feedback} role="status">{t("saved")}</p> : null;
}

function PublishSwitch({ name, label, defaultChecked }: { name: string; label: string; defaultChecked: boolean }) {
  return (
    <label className={styles.switch}>
      <input type="checkbox" name={name} defaultChecked={defaultChecked} />
      <span>{label}</span>
    </label>
  );
}

function OptionSelect({
  props,
  options,
  emptyLabel,
  defaultValue,
}: {
  props: Parameters<Parameters<typeof Field>[0]["children"]>[0];
  options: OptionChoice[];
  emptyLabel: string;
  defaultValue: string;
}) {
  // Keyed by the default: React's form reset restores a <select> to the value it mounted with,
  // so remounting is what makes a failed save keep the chosen option.
  return (
    <select key={defaultValue} {...props} defaultValue={defaultValue}>
      <option value="">{emptyLabel}</option>
      {options.map((option) => (
        <option key={option.id} value={option.id}>{option.nameZh}</option>
      ))}
    </select>
  );
}

export interface MerchantFormValues {
  id: string;
  nameZh: string;
  nameEn: string;
  categoryId: string;
  mapsUrl: string;
  coordinates: string;
  isPublished: boolean;
}

export function MerchantForm({ merchant, categories }: { merchant?: MerchantFormValues; categories: OptionChoice[] }) {
  const t = useTranslations("merchantAdmin");
  const [state, action, pending] = useActionState(saveMerchant, {});
  const values = initial(state, {
    nameZh: merchant?.nameZh ?? "",
    nameEn: merchant?.nameEn ?? "",
    categoryId: merchant?.categoryId ?? "",
    mapsUrl: merchant?.mapsUrl ?? "",
    coordinates: merchant?.coordinates ?? "",
    isPublished: merchant?.isPublished ? "on" : "",
  });

  return (
    <form action={action} className={styles.form}>
      {merchant ? <input type="hidden" name="id" value={merchant.id} /> : null}
      <div className={styles.grid}>
        <Field state={state} name="nameZh" label={t("nameZh")}>
          {(props) => <input {...props} required maxLength={120} defaultValue={values.text("nameZh")} />}
        </Field>
        <Field state={state} name="nameEn" label={t("nameEn")}>
          {(props) => <input {...props} maxLength={120} defaultValue={values.text("nameEn")} />}
        </Field>
      </div>
      <Field state={state} name="categoryId" label={t("category")}>
        {(props) => <OptionSelect props={props} options={categories} emptyLabel={t("noCategoryOption")} defaultValue={values.text("categoryId")} />}
      </Field>
      <Field state={state} name="mapsUrl" label={t("mapsUrl")} hint={t("mapsUrlHint")}>
        {(props) => <input {...props} type="url" inputMode="url" defaultValue={values.text("mapsUrl")} />}
      </Field>
      <Field state={state} name="coordinates" label={t("coordinates")} hint={t("coordinatesHint")}>
        {(props) => <input {...props} inputMode="decimal" placeholder="25.0170553, 121.5323589" defaultValue={values.text("coordinates")} />}
      </Field>
      <PublishSwitch name="isPublished" label={t("isPublished")} defaultChecked={values.checked("isPublished")} />
      <p className={styles.hint}>{t("merchantPublishedHint")}</p>
      <div className={styles.actions}>
        <button type="submit" className="btn btn-primary" disabled={pending}>
          {pending ? t("saving") : merchant ? t("save") : t("create")}
        </button>
      </div>
      <Feedback state={state} pending={pending} />
    </form>
  );
}

export interface OfferFormValues {
  id: string;
  titleZh: string;
  titleEn: string;
  descriptionZh: string;
  descriptionEn: string;
  eligibilityId: string;
  limitationsZh: string;
  limitationsEn: string;
  dueDate: string;
  isPublished: boolean;
  sortOrder: number;
}

export function OfferForm({ merchantId, offer, eligibilities }: { merchantId: string; offer?: OfferFormValues; eligibilities: OptionChoice[] }) {
  const t = useTranslations("merchantAdmin");
  const [state, action, pending] = useActionState(saveOffer, {});
  const values = initial(state, {
    titleZh: offer?.titleZh ?? "",
    titleEn: offer?.titleEn ?? "",
    descriptionZh: offer?.descriptionZh ?? "",
    descriptionEn: offer?.descriptionEn ?? "",
    eligibilityId: offer?.eligibilityId ?? "",
    limitationsZh: offer?.limitationsZh ?? "",
    limitationsEn: offer?.limitationsEn ?? "",
    dueDate: offer?.dueDate ?? "",
    isPublished: offer ? (offer.isPublished ? "on" : "") : "on",
    sortOrder: String(offer?.sortOrder ?? 0),
  });

  return (
    <form action={action} className={styles.form}>
      <input type="hidden" name="merchantId" value={merchantId} />
      {offer ? <input type="hidden" name="id" value={offer.id} /> : null}
      <div className={styles.grid}>
        <Field state={state} name="titleZh" label={t("titleZh")}>
          {(props) => <input {...props} required maxLength={120} defaultValue={values.text("titleZh")} />}
        </Field>
        <Field state={state} name="titleEn" label={t("titleEn")}>
          {(props) => <input {...props} maxLength={120} defaultValue={values.text("titleEn")} />}
        </Field>
        <Field state={state} name="descriptionZh" label={t("descriptionZh")}>
          {(props) => <textarea {...props} required rows={3} maxLength={4000} defaultValue={values.text("descriptionZh")} />}
        </Field>
        <Field state={state} name="descriptionEn" label={t("descriptionEn")}>
          {(props) => <textarea {...props} rows={3} maxLength={4000} defaultValue={values.text("descriptionEn")} />}
        </Field>
        <Field state={state} name="limitationsZh" label={t("limitationsZh")}>
          {(props) => <textarea {...props} rows={2} maxLength={4000} defaultValue={values.text("limitationsZh")} />}
        </Field>
        <Field state={state} name="limitationsEn" label={t("limitationsEn")}>
          {(props) => <textarea {...props} rows={2} maxLength={4000} defaultValue={values.text("limitationsEn")} />}
        </Field>
      </div>
      <div className={styles.gridThree}>
        <Field state={state} name="eligibilityId" label={t("eligibility")}>
          {(props) => <OptionSelect props={props} options={eligibilities} emptyLabel={t("noEligibilityOption")} defaultValue={values.text("eligibilityId")} />}
        </Field>
        <Field state={state} name="dueDate" label={t("dueDate")} hint={t("dueDateHint")}>
          {(props) => <input {...props} type="date" defaultValue={values.text("dueDate")} />}
        </Field>
        <Field state={state} name="sortOrder" label={t("sortOrder")} hint={t("sortOrderHint")}>
          {(props) => <input {...props} type="number" min={0} max={9999} step={1} defaultValue={values.text("sortOrder")} />}
        </Field>
      </div>
      <PublishSwitch name="isPublished" label={t("offerPublished")} defaultChecked={values.checked("isPublished")} />
      <div className={styles.actions}>
        <button type="submit" className="btn btn-primary" disabled={pending}>
          {pending ? t("saving") : offer ? t("save") : t("addOffer")}
        </button>
      </div>
      <Feedback state={state} pending={pending} />
    </form>
  );
}

export interface OptionValues {
  id: string;
  nameZh: string;
  nameEn: string;
  sortOrder: number;
}

export function OptionForm({ kind, option }: { kind: "category" | "eligibility"; option?: OptionValues }) {
  const t = useTranslations("merchantAdmin");
  const [state, action, pending] = useActionState(saveOption, {});
  const values = initial(state, {
    nameZh: option?.nameZh ?? "",
    nameEn: option?.nameEn ?? "",
    sortOrder: String(option?.sortOrder ?? 0),
  });

  return (
    <form action={action} className={styles.optionForm}>
      <input type="hidden" name="kind" value={kind} />
      {option ? <input type="hidden" name="id" value={option.id} /> : null}
      <Field state={state} name="nameZh" label={t("optionNameZh")}>
        {(props) => <input {...props} required maxLength={60} defaultValue={values.text("nameZh")} />}
      </Field>
      <Field state={state} name="nameEn" label={t("optionNameEn")}>
        {(props) => <input {...props} maxLength={60} defaultValue={values.text("nameEn")} />}
      </Field>
      <Field state={state} name="sortOrder" label={t("sortOrder")}>
        {(props) => <input {...props} type="number" min={0} max={9999} step={1} defaultValue={values.text("sortOrder")} />}
      </Field>
      <button type="submit" className={`btn ${option ? "btn-outline" : "btn-primary"}`} disabled={pending}>
        {pending ? t("saving") : option ? t("save") : t("addOption")}
      </button>
      <div className={styles.optionFeedback}>
        <Feedback state={state} pending={pending} />
      </div>
    </form>
  );
}

const DELETE_ACTIONS = { merchant: deleteMerchant, offer: deleteOffer, option: deleteOption };

/** Deletion asks for confirmation first; the server action re-checks permission. */
export function DeleteButton({
  target,
  fields,
  confirmText,
  label,
}: {
  target: keyof typeof DELETE_ACTIONS;
  fields: Record<string, string>;
  confirmText: string;
  label: string;
}) {
  return (
    <form
      action={DELETE_ACTIONS[target]}
      onSubmit={(event) => {
        if (!window.confirm(confirmText)) event.preventDefault();
      }}
    >
      {Object.entries(fields).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <button type="submit" className={styles.deleteButton}>{label}</button>
    </form>
  );
}

export function ImportPanel() {
  const t = useTranslations("merchantAdmin");
  const [state, action, pending] = useActionState(importFromSheet, {});
  return (
    <section className={`${styles.panel} ${styles.importPanel}`} aria-labelledby="merchant-import-title">
      <h2 id="merchant-import-title">{t("importTitle")}</h2>
      <p>{t("importDescription")}</p>
      <form action={action}>
        <button type="submit" className="btn btn-primary" disabled={pending || Boolean(state.summary)}>
          {pending ? t("importing") : t("importButton")}
        </button>
      </form>
      {state.summary ? <p className={styles.feedback} role="status">{t("importDone", { ...state.summary })}</p> : null}
      {state.error ? <p className={`${styles.feedback} ${styles.feedbackError}`} role="alert">{t(`importErrors.${state.error}`)}</p> : null}
    </section>
  );
}
