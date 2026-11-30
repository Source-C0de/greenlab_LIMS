import { useState } from "react";
import type { Client } from "@/domain/client/model";
import { useClients } from "@/presentation/hooks/useClients";
import { DataTable } from "@/presentation/components/shared/DataTable";
import { Button } from "@/shared/ui/button";
import { Plus, Building2, MapPin, Phone, Mail, Loader2, Edit, Trash2 } from "lucide-react";
import { useAppContext } from "@/presentation/providers/AppContext";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogFooter,
  DialogDescription
} from "@/shared/ui/dialog";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/shared/ui/sheet";
import { Input } from "@/shared/ui/input";
import { Label } from "@/shared/ui/label";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { toast } from "sonner";
import { clientsLabelsByLanguage } from "@/shared/i18n/domains/clients";

/**
 * The add-client form mirrors the backend's `ClientCreate` payload — the
 * fields the `clients` table actually has.
 *
 * The client contact block (VAT ref., building, city, area, post code,
 * country) is now backed by real columns, so the form collects it and the
 * values round-trip through `/api/v1/clients`.
 *
 * TWO FIELDS ARE STILL NOT COLLECTABLE, and are deliberately absent rather
 * than faked: the Arabic company name and the industry sector. The
 * `clients` table has no column for either, and the backend's adapter
 * supplies the documented defaults (`""` and `"Other"`).
 */
const clientSchema = z.object({
  name: z.string().min(3, "Company name must be at least 3 characters"),
  contactPerson: z.string().min(2, "Contact person is required"),
  email: z.string().email("Invalid email address"),
  phone: z.string().min(10, "Invalid phone number"),
  address: z.string().min(5, "Address is required"),
  // --- The client contact block -------------------------------------------
  // The `max()` mirrors the backend's column lengths, so an over-long value
  // fails here rather than as a 422 from the API. All optional.
  vatNo: z.string().max(32).optional(),
  building: z.string().max(128).optional(),
  area: z.string().max(128).optional(),
  city: z.string().max(128).optional(),
  postalCode: z.string().max(16).optional(),
  country: z.string().max(128).optional(),
});

type ClientFormValues = z.infer<typeof clientSchema>;

export default function ClientsList() {
  const { language } = useAppContext();
  const isRtl = language === "ar";
  const labels = clientsLabelsByLanguage[isRtl ? "ar" : "en"];
  const { clients, createClient } = useClients();
  const [isSubmiting, setIsSubmiting] = useState(false);
  const [addDialogOpen, setAddDialogOpen] = useState(false);
  const [manageSheetOpen, setManageSheetOpen] = useState(false);
  const [selectedClient, setSelectedClient] = useState<Client | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors }
  } = useForm<ClientFormValues>({
    resolver: zodResolver(clientSchema),
  });

  const onAddClient = async (data: ClientFormValues) => {
    setIsSubmiting(true);
    const result = await createClient({
      name: data.name,
      contactEmail: data.email,
      // The form's "Mobile" field — the backend stores it in `contact_phone`.
      contactPhone: data.phone,
      contactPerson: data.contactPerson,
      address: data.address,
      ...(data.vatNo ? { vatNo: data.vatNo } : {}),
      ...(data.building ? { building: data.building } : {}),
      ...(data.area ? { area: data.area } : {}),
      ...(data.city ? { city: data.city } : {}),
      ...(data.postalCode ? { postalCode: data.postalCode } : {}),
      ...(data.country ? { country: data.country } : {}),
    });
    setIsSubmiting(false);
    if (result.ok) {
      setAddDialogOpen(false);
      reset();
      toast.success(labels.createdSuccessfully);
    } else {
      toast.error(result.error.message);
    }
  };

  const handleManage = (client: Client) => {
    setSelectedClient(client);
    setManageSheetOpen(true);
  };

  const columns = [
    {
      key: "name",
      header: labels.columnName,
      render: (item: Client) => (
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-md bg-primary/10 flex items-center justify-center text-primary shrink-0">
            <Building2 className="h-5 w-5" />
          </div>
          <div>
            <p className="font-medium">{isRtl && item.nameAr ? item.nameAr : item.nameEn}</p>
            {item.contactPerson && (
              <p className="text-xs text-muted-foreground">{item.contactPerson}</p>
            )}
          </div>
        </div>
      )
    },
    {
      key: "contact",
      header: labels.columnContact,
      render: (item: Client) => (
        <div className="text-sm space-y-1">
          {item.email && (
            <div className="flex items-center gap-2 text-muted-foreground">
              <Mail className="h-3.5 w-3.5" />
              <span>{item.email}</span>
            </div>
          )}
          {item.phone && (
            <div className="flex items-center gap-2 text-muted-foreground">
              <Phone className="h-3.5 w-3.5" />
              <span>{item.phone}</span>
            </div>
          )}
        </div>
      )
    },
    {
      key: "city",
      header: labels.columnLocation,
      render: (item: Client) => (
        <div className="flex items-center gap-1.5 text-sm">
          <MapPin className="h-3.5 w-3.5 text-muted-foreground" />
          <span>{item.address || labels.notSpecified}</span>
        </div>
      )
    },
    {
      key: "actions",
      header: labels.columnActions,
      render: (item: Client) => (
        <Button variant="ghost" size="sm" onClick={() => handleManage(item)}>
          {labels.manage}
        </Button>
      )
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">
            {labels.title}
          </h1>
          <p className="text-muted-foreground mt-1">
            {labels.subtitle}
          </p>
        </div>

        <Dialog open={addDialogOpen} onOpenChange={setAddDialogOpen}>
          <DialogTrigger asChild>
            <Button>
              <Plus className="mr-2 h-4 w-4" /> {labels.addClient}
            </Button>
          </DialogTrigger>
          <DialogContent className="sm:max-w-[640px] max-h-[85vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>{labels.addNewTitle}</DialogTitle>
              <DialogDescription>
                {labels.addNewDescription}
              </DialogDescription>
            </DialogHeader>

            <form onSubmit={handleSubmit(onAddClient)} className="space-y-4 py-4">
              <div className="grid gap-2">
                <Label htmlFor="name">{labels.companyName}</Label>
                <Input id="name" placeholder="e.g. Alkhuzama Medical Factory" {...register("name")} />
                {errors.name && <p className="text-xs text-destructive">{errors.name.message}</p>}
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="grid gap-2">
                  <Label htmlFor="contactPerson">{labels.contactPerson}</Label>
                  <Input id="contactPerson" placeholder="e.g. Mr. Khaled Abu" {...register("contactPerson")} />
                  {errors.contactPerson && <p className="text-xs text-destructive">{errors.contactPerson.message}</p>}
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="email">{labels.email}</Label>
                  <Input id="email" type="email" placeholder="client@example.com" {...register("email")} />
                  {errors.email && <p className="text-xs text-destructive">{errors.email.message}</p>}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="grid gap-2">
                  <Label htmlFor="phone">{labels.mobile}</Label>
                  <Input id="phone" placeholder="+966..." {...register("phone")} />
                  {errors.phone && <p className="text-xs text-destructive">{errors.phone.message}</p>}
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="address">{labels.address}</Label>
                  <Input id="address" placeholder="Street, district, city" {...register("address")} />
                  {errors.address && <p className="text-xs text-destructive">{errors.address.message}</p>}
                </div>
              </div>

              {/* The client contact block — the columns the backend added
                  for the client information block. */}
              <fieldset className="grid gap-4">
                <legend className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
                  {labels.contactBlockHeading}
                </legend>

                <div className="grid grid-cols-2 gap-4">
                  <div className="grid gap-2">
                    <Label htmlFor="vatNo">{labels.vatNo}</Label>
                    <Input id="vatNo" placeholder="300012345600003" {...register("vatNo")} />
                    {errors.vatNo && <p className="text-xs text-destructive">{errors.vatNo.message}</p>}
                  </div>
                  <div className="grid gap-2">
                    <Label htmlFor="building">{labels.building}</Label>
                    <Input id="building" placeholder="e.g. Exit 7" {...register("building")} />
                    {errors.building && <p className="text-xs text-destructive">{errors.building.message}</p>}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div className="grid gap-2">
                    <Label htmlFor="city">{labels.city}</Label>
                    <Input id="city" placeholder="e.g. Riyadh" {...register("city")} />
                    {errors.city && <p className="text-xs text-destructive">{errors.city.message}</p>}
                  </div>
                  <div className="grid gap-2">
                    <Label htmlFor="area">{labels.area}</Label>
                    <Input id="area" placeholder="e.g. Al Kharj Road" {...register("area")} />
                    {errors.area && <p className="text-xs text-destructive">{errors.area.message}</p>}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div className="grid gap-2">
                    <Label htmlFor="postalCode">{labels.postalCode}</Label>
                    <Input id="postalCode" placeholder="e.g. 11432" {...register("postalCode")} />
                    {errors.postalCode && <p className="text-xs text-destructive">{errors.postalCode.message}</p>}
                  </div>
                  <div className="grid gap-2">
                    <Label htmlFor="country">{labels.country}</Label>
                    <Input id="country" placeholder="e.g. Kingdom of Saudi Arabia" {...register("country")} />
                    {errors.country && <p className="text-xs text-destructive">{errors.country.message}</p>}
                  </div>
                </div>
              </fieldset>

              <DialogFooter className="pt-4">
                <Button type="button" variant="ghost" onClick={() => setAddDialogOpen(false)}>
                  {labels.cancel}
                </Button>
                <Button type="submit" disabled={isSubmiting}>
                  {isSubmiting ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      {labels.creating}
                    </>
                  ) : (labels.createClient)}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      <DataTable
        data={clients as Client[]}
        columns={columns}
        searchKey="nameEn"
        searchPlaceholder={labels.searchPlaceholder}
      />

      {/* Management Drawer */}
      <Sheet open={manageSheetOpen} onOpenChange={setManageSheetOpen}>
        <SheetContent className="sm:max-w-md overflow-y-auto">
          <SheetHeader>
            <SheetTitle>{labels.manageTitle}</SheetTitle>
            <SheetDescription>
              {labels.manageDescription}
            </SheetDescription>
          </SheetHeader>

          {selectedClient && (
            <div className="mt-8 space-y-6">
              <div className="flex items-center gap-4 p-4 border rounded-lg bg-muted/30">
                <div className="h-12 w-12 rounded-full bg-primary/10 flex items-center justify-center text-primary">
                  <Building2 className="h-6 w-6" />
                </div>
                <div>
                  <h3 className="font-bold text-lg">
                    {isRtl && selectedClient.nameAr ? selectedClient.nameAr : selectedClient.nameEn}
                  </h3>
                  <p className="text-sm text-muted-foreground">{selectedClient.sector}</p>
                </div>
              </div>

              <div className="space-y-4">
                <h4 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
                  {labels.accountInformation}
                </h4>
                <div className="grid gap-4">
                  {selectedClient.contactPerson && (
                    <div className="flex justify-between items-center text-sm border-b pb-2">
                      <span className="text-muted-foreground">{labels.contactPerson}</span>
                      <span>{selectedClient.contactPerson}</span>
                    </div>
                  )}
                  <div className="flex justify-between items-center text-sm border-b pb-2">
                    <span className="text-muted-foreground">{labels.contactEmail}</span>
                    <span>{selectedClient.email || "—"}</span>
                  </div>
                  <div className="flex justify-between items-center text-sm border-b pb-2">
                    <span className="text-muted-foreground">{labels.mobile}</span>
                    <span>{selectedClient.phone || "—"}</span>
                  </div>
                  <div className="flex justify-between items-center text-sm border-b pb-2">
                    <span className="text-muted-foreground">{labels.address}</span>
                    <span className="text-end max-w-[60%]">{selectedClient.address || "—"}</span>
                  </div>
                </div>
              </div>

              {/* The client contact block. Every field shows — an em-dash
                  where the value is blank — so no field silently drops off
                  the sheet. */}
              <div className="space-y-4">
                <h4 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
                  {labels.contactBlockHeading}
                </h4>
                <div className="grid gap-4">
                  <div className="flex justify-between items-center text-sm border-b pb-2">
                    <span className="text-muted-foreground">{labels.vatNo}</span>
                    <span>{selectedClient.vatNo || "—"}</span>
                  </div>
                  <div className="flex justify-between items-center text-sm border-b pb-2">
                    <span className="text-muted-foreground">{labels.building}</span>
                    <span>{selectedClient.building || "—"}</span>
                  </div>
                  <div className="flex justify-between items-center text-sm border-b pb-2">
                    <span className="text-muted-foreground">{labels.city}</span>
                    <span>{selectedClient.city || "—"}</span>
                  </div>
                  <div className="flex justify-between items-center text-sm border-b pb-2">
                    <span className="text-muted-foreground">{labels.area}</span>
                    <span>{selectedClient.area || "—"}</span>
                  </div>
                  <div className="flex justify-between items-center text-sm border-b pb-2">
                    <span className="text-muted-foreground">{labels.postalCode}</span>
                    <span>{selectedClient.postalCode || "—"}</span>
                  </div>
                  <div className="flex justify-between items-center text-sm border-b pb-2">
                    <span className="text-muted-foreground">{labels.country}</span>
                    <span className="text-end max-w-[60%]">{selectedClient.country || "—"}</span>
                  </div>
                </div>
              </div>

              <div className="pt-6 flex gap-3">
                <Button variant="outline" className="flex-1">
                  <Edit className="mr-2 h-4 w-4" /> {labels.editProfile}
                </Button>
                <Button variant="outline" className="flex-1 text-destructive hover:bg-destructive/10">
                  <Trash2 className="mr-2 h-4 w-4" /> {labels.deactivate}
                </Button>
              </div>
            </div>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
