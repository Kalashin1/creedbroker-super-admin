import React, { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  PieChart,
  Loader2,
  RefreshCw,
  Search,
  TrendingUp,
  DollarSign,
  Users,
} from "lucide-react";
import { toast } from "react-toastify";
import DashboardLayout from "../components/Layout";
import { fetchAllInvestments } from "../../../services/adminInvestment.service";
import type { AdminInvestment } from "../../../types/investment.types";
import { SCREENS } from "../../../navigation/constants";

const formatCurrency = (amount: number) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(amount);

const formatDate = (date?: Date) =>
  date
    ? date.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      })
    : "—";

const AdminPortfolio: React.FC = () => {
  const [investments, setInvestments] = useState<AdminInvestment[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");

  const loadInvestments = async () => {
    setLoading(true);
    try {
      const data = await fetchAllInvestments();
      setInvestments(data.filter((investment) => investment.status === "active"));
    } catch (err) {
      console.error(err);
      toast.error("Failed to load ongoing investments");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadInvestments();
  }, []);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return investments;
    return investments.filter(
      (investment) =>
        investment.userName.toLowerCase().includes(query) ||
        investment.userEmail.toLowerCase().includes(query) ||
        investment.packageName.toLowerCase().includes(query),
    );
  }, [investments, search]);

  const stats = useMemo(() => {
    const uniqueUsers = new Set(investments.map((investment) => investment.userId));
    return {
      count: investments.length,
      users: uniqueUsers.size,
      invested: investments.reduce((sum, investment) => sum + investment.amount, 0),
      profit: investments.reduce(
        (sum, investment) => sum + investment.totalProfit,
        0,
      ),
    };
  }, [investments]);

  return (
    <DashboardLayout>
      <div className="space-y-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-cyan-500/20 bg-cyan-500/10">
              <PieChart className="h-5 w-5 text-cyan-400" />
            </div>
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">
                Portfolio
              </h1>
              <p className="mt-0.5 text-sm text-slate-400">
                Ongoing investments currently held by users
              </p>
            </div>
          </div>
          <button
            onClick={() => void loadInvestments()}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-900/50 px-4 py-2.5 text-sm font-semibold text-slate-300 transition hover:bg-slate-800"
          >
            <RefreshCw className="h-4 w-4" />
            Refresh
          </button>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[
            {
              label: "Active investments",
              value: stats.count.toString(),
              icon: TrendingUp,
            },
            {
              label: "Investors",
              value: stats.users.toString(),
              icon: Users,
            },
            {
              label: "Amount invested",
              value: formatCurrency(stats.invested),
              icon: DollarSign,
            },
            {
              label: "Accrued profit",
              value: formatCurrency(stats.profit),
              icon: PieChart,
            },
          ].map((card) => (
            <div
              key={card.label}
              className="rounded-2xl border border-slate-800 bg-slate-900/50 p-5"
            >
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  {card.label}
                </p>
                <card.icon className="h-4 w-4 text-cyan-400" />
              </div>
              <p className="mt-3 text-2xl font-bold text-white">{card.value}</p>
            </div>
          ))}
        </div>

        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by user, email, or package..."
            className="w-full rounded-xl border border-slate-800 bg-slate-900/50 py-2.5 pl-10 pr-4 text-sm text-white placeholder-slate-500 outline-none transition focus:border-emerald-500/50"
          />
        </div>

        <div className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/50">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-20">
              <Loader2 className="h-8 w-8 animate-spin text-cyan-400" />
              <p className="mt-3 text-sm text-slate-400">
                Loading ongoing investments...
              </p>
            </div>
          ) : filtered.length === 0 ? (
            <div className="px-6 py-16 text-center">
              <p className="text-sm text-slate-400">
                {investments.length === 0
                  ? "No users currently have an active investment."
                  : "No ongoing investments match that search."}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead className="border-b border-slate-800 bg-slate-950/50">
                  <tr>
                    <th className="px-6 py-3.5 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      User
                    </th>
                    <th className="px-6 py-3.5 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      Package
                    </th>
                    <th className="px-6 py-3.5 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      Amount
                    </th>
                    <th className="px-6 py-3.5 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-400 hidden md:table-cell">
                      Profit
                    </th>
                    <th className="px-6 py-3.5 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-400 hidden lg:table-cell">
                      Started
                    </th>
                    <th className="px-6 py-3.5 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-400 hidden lg:table-cell">
                      Ends
                    </th>
                    <th className="px-6 py-3.5 text-right text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      Profile
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {filtered.map((investment) => (
                    <tr key={`${investment.userId}-${investment.id}`}>
                      <td className="px-6 py-4">
                        <p className="text-sm font-semibold text-white">
                          {investment.userName}
                        </p>
                        <p className="text-xs text-slate-500">
                          {investment.userEmail}
                        </p>
                      </td>
                      <td className="px-6 py-4 text-sm text-slate-300">
                        {investment.packageName}
                      </td>
                      <td className="px-6 py-4 text-sm font-semibold text-white">
                        {formatCurrency(investment.amount)}
                      </td>
                      <td className="px-6 py-4 text-sm text-emerald-400 hidden md:table-cell">
                        {formatCurrency(investment.totalProfit)}
                      </td>
                      <td className="px-6 py-4 text-sm text-slate-400 hidden lg:table-cell">
                        {formatDate(investment.startDate)}
                      </td>
                      <td className="px-6 py-4 text-sm text-slate-400 hidden lg:table-cell">
                        {formatDate(investment.endDate)}
                      </td>
                      <td className="px-6 py-4 text-right">
                        <Link
                          to={SCREENS.USER_PROFILE(investment.userId)}
                          className="text-xs font-semibold text-cyan-400 hover:text-cyan-300"
                        >
                          View user
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </DashboardLayout>
  );
};

export default AdminPortfolio;
