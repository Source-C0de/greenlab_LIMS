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

/**
 * The add-client form mirrors the backend's `ClientCreate` payload — the
 * fields the `clients` table actually has. The old form asked for a VAT
 * number, an industry type and a city; none of those are columns, so they
 * were dropped rather than faked.
 */
const clientSchema = z.object({
  name: z.string().min(3, "Company name must be at least 3 characters"),
  contactPerson: z.string().min(2, "Contact person is required"),
  email: z.string().email("Invalid email address"),
  phone: z.string().min(10, "Invalid phone number"),
  address: z.string().min(5, "Address is required"),
});

type ClientFormValues = z.infer<typeof clientSchema>;

export default function ClientsList() {
  const { language } = useAppContext();
  const isRtl = language === "ar";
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
      contactPhone: data.phone,
      contactPerson: data.contactPerson,
      address: data.address,
    });
    setIsSubmiting(false);
    if (result.ok) {
      setAddDialogOpen(false);
      reset();
      toast.success(isRtl ? "تم إضافة العميل بنجاح" : "Client added successfully");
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
      header: isRtl ? "اسم العميل" : "Client Name",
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
      header: isRtl ? "التواصل" : "Contact",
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
      header: isRtl ? "الموقع" : "Location",
      render: (item: Client) => (
        <div className="flex items-center gap-1.5 text-sm">
          <MapPin className="h-3.5 w-3.5 text-muted-foreground" />
          <span>{item.address || (isRtl ? "غير محدد" : "Not specified")}</span>
        </div>
      )
    },
    {
      key: "actions",
      header: "",
      render: (item: Client) => (
        <Button variant="ghost" size="sm" onClick={() => handleManage(item)}>
          {isRtl ? "إدارة" : "Manage"}
        </Button>
      )
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">
            {isRtl ? "دليل العملاء" : "Clients Directory"}
          </h1>
          <p className="text-muted-foreground mt-1">
            {isRtl
              ? "إدارة عملاء المختبر وفواتيرهم"
              : "Manage laboratory clients and billing details"}
          </p>
        </div>

        <Dialog open={addDialogOpen} onOpenChange={setAddDialogOpen}>
          <DialogTrigger asChild>
            <Button>
              <Plus className="mr-2 h-4 w-4" /> {isRtl ? "إضافة عميل" : "Add Client"}
            </Button>
          </DialogTrigger>
          <DialogContent className="sm:max-w-[600px]">
            <DialogHeader>
              <DialogTitle>{isRtl ? "إضافة عميل جديد" : "Add New Client"}</DialogTitle>
              <DialogDescription>
                {isRtl
                  ? "تسجيل عميل مؤسسي جديد لخدمات المختبر."
                  : "Register a new corporate client for laboratory services."}
              </DialogDescription>
            </DialogHeader>

            <form onSubmit={handleSubmit(onAddClient)} className="space-y-4 py-4">
              <div className="grid gap-2">
                <Label htmlFor="name">{isRtl ? "اسم الشركة" : "Company Name"}</Label>
                <Input id="name" placeholder="e.g. Alkhuzama Medical Factory" {...register("name")} />
                {errors.name && <p className="text-xs text-destructive">{errors.name.message}</p>}
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="grid gap-2">
                  <Label htmlFor="contactPerson">{isRtl ? "مسؤول التواصل" : "Contact Person"}</Label>
                  <Input id="contactPerson" placeholder="e.g. Mr. Khaled Abu" {...register("contactPerson")} />
                  {errors.contactPerson && <p className="text-xs text-destructive">{errors.contactPerson.message}</p>}
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="email">{isRtl ? "البريد الإلكتروني" : "Email"}</Label>
                  <Input id="email" type="email" placeholder="client@example.com" {...register("email")} />
                  {errors.email && <p className="text-xs text-destructive">{errors.email.message}</p>}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="grid gap-2">
                  <Label htmlFor="phone">{isRtl ? "الهاتف" : "Phone"}</Label>
                  <Input id="phone" placeholder="+966..." {...register("phone")} />
                  {errors.phone && <p className="text-xs text-destructive">{errors.phone.message}</p>}
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="address">{isRtl ? "العنوان" : "Address"}</Label>
                  <Input id="address" placeholder="Street, district, city" {...register("address")} />
                  {errors.address && <p className="text-xs text-destructive">{errors.address.message}</p>}
                </div>
              </div>

              <DialogFooter className="pt-4">
                <Button type="button" variant="ghost" onClick={() => setAddDialogOpen(false)}>
                  {isRtl ? "إلغاء" : "Cancel"}
                </Button>
                <Button type="submit" disabled={isSubmiting}>
                  {isSubmiting ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      {isRtl ? "جارٍ الحفظ..." : "Creating..."}
                    </>
                  ) : (isRtl ? "إضافة العميل" : "Create Client")}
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
        searchPlaceholder={isRtl ? "بحث في العملاء..." : "Search clients..."}
      />

      {/* Management Drawer */}
      <Sheet open={manageSheetOpen} onOpenChange={setManageSheetOpen}>
        <SheetContent className="sm:max-w-md">
          <SheetHeader>
            <SheetTitle>{isRtl ? "إدارة العميل" : "Manage Client"}</SheetTitle>
            <SheetDescription>
              {isRtl
                ? "عرض وإدارة إعدادات حساب العميل."
                : "View and manage settings for this client account."}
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
                  {isRtl ? "معلومات الحساب" : "Account Information"}
                </h4>
                <div className="grid gap-4">
                  {selectedClient.contactPerson && (
                    <div className="flex justify-between items-center text-sm border-b pb-2">
                      <span className="text-muted-foreground">{isRtl ? "مسؤول التواصل" : "Contact Person"}</span>
                      <span>{selectedClient.contactPerson}</span>
                    </div>
                  )}
                  <div className="flex justify-between items-center text-sm border-b pb-2">
                    <span className="text-muted-foreground">{isRtl ? "البريد الإلكتروني" : "Contact Email"}</span>
                    <span>{selectedClient.email || "—"}</span>
                  </div>
                  <div className="flex justify-between items-center text-sm border-b pb-2">
                    <span className="text-muted-foreground">{isRtl ? "الهاتف" : "Phone"}</span>
                    <span>{selectedClient.phone || "—"}</span>
                  </div>
                  <div className="flex justify-between items-center text-sm border-b pb-2">
                    <span className="text-muted-foreground">{isRtl ? "العنوان" : "Address"}</span>
                    <span className="text-right max-w-[60%]">{selectedClient.address || "—"}</span>
                  </div>
                </div>
              </div>

              <div className="pt-6 flex gap-3">
                <Button variant="outline" className="flex-1">
                  <Edit className="mr-2 h-4 w-4" /> {isRtl ? "تعديل" : "Edit Profile"}
                </Button>
                <Button variant="outline" className="flex-1 text-destructive hover:bg-destructive/10">
                  <Trash2 className="mr-2 h-4 w-4" /> {isRtl ? "تعطيل" : "Deactivate"}
                </Button>
              </div>
            </div>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
